// Wat kost een extra venster? Zelfde WKWebView als de app (wry). Maakt een project met N sporen,
// meet het hoofdvenster, opent extra vensters (window.open -> nieuwe WKWebView) en meet opnieuw,
// stil en tijdens afspelen. Geheugen = phys_footprint van elk WebContent-proces, CPU uit rusage.
import AppKit
import WebKit
import Darwin

let args = CommandLine.arguments
let base = args.count > 1 ? args[1] : "http://localhost:4027"
let nTracks = args.count > 2 ? Int(args[2])! : 20
let extras = args.count > 3 ? Int(args[3])! : 2
let sampleSec = 10.0

var tb = mach_timebase_info_data_t()
mach_timebase_info(&tb)
func usage(_ pid: pid_t) -> (cpu: Double, mem: Double)? {
  var ri = rusage_info_v4()
  let r = withUnsafeMutablePointer(to: &ri) { p in
    p.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) { proc_pid_rusage(pid, RUSAGE_INFO_V4, $0) }
  }
  if r != 0 { return nil }
  let ns = Double(ri.ri_user_time + ri.ri_system_time) * Double(tb.numer) / Double(tb.denom)
  return (ns / 1e9, Double(ri.ri_phys_footprint) / 1048576)
}
func pids(_ name: String) -> [pid_t] {
  let p = Process()
  p.executableURL = URL(fileURLWithPath: "/usr/bin/pgrep")
  p.arguments = ["-f", name]
  let out = Pipe()
  p.standardOutput = out
  try? p.run()
  p.waitUntilExit()
  return String(data: out.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8)!.split(separator: "\n").compactMap { pid_t($0) }
}

final class App: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate {
  var views: [WKWebView] = []
  var windows: [NSWindow] = []
  let config: WKWebViewConfiguration = {
    let c = WKWebViewConfiguration()
    c.mediaTypesRequiringUserActionForPlayback = []
    c.preferences.javaScriptCanOpenWindowsAutomatically = true
    return c
  }()

  func make(_ cfg: WKWebViewConfiguration, x: CGFloat) -> WKWebView {
    let scr = NSScreen.main!.visibleFrame
    let i = CGFloat(views.count)
    let ww = scr.width / 3, hh = min(scr.height, 860)
    let w = NSWindow(contentRect: NSRect(x: scr.minX + i * ww, y: scr.minY, width: ww, height: hh), styleMask: [.titled, .resizable, .closable], backing: .buffered, defer: false)
    let v = WKWebView(frame: w.contentView!.bounds, configuration: cfg)
    v.autoresizingMask = [.width, .height]
    // Het scherm van de Mini is vergrendeld: zonder dit telt elk venster als verborgen en tekent WebKit niets.
    let sel = NSSelectorFromString("_setWindowOcclusionDetectionEnabled:")
    if v.responds(to: sel) { _ = v.perform(sel, with: nil) } else { print("{\"occlusion\":\"onbekend\"}") }
    v.uiDelegate = self
    v.navigationDelegate = self
    w.contentView!.addSubview(v)
    w.makeKeyAndOrderFront(nil)
    windows.append(w)
    views.append(v)
    return v
  }
  // Zoals de app (Tauri): elk venster een eigen WKWebView met een eigen WebContent-proces.
  func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    let c = WKWebViewConfiguration()
    c.websiteDataStore = config.websiteDataStore
    c.mediaTypesRequiringUserActionForPlayback = []
    let v = make(c, x: CGFloat(60 * views.count))
    if let u = action.request.url { v.load(URLRequest(url: u)) }
    return nil
  }

  func js(_ v: WKWebView, _ code: String) async -> Any? {
    try? await v.callAsyncJavaScript(code, contentWorld: .page)
  }
  func wait(_ s: Double) async { try? await Task.sleep(nanoseconds: UInt64(s * 1e9)) }
  func pid(_ v: WKWebView) -> pid_t { (v.value(forKey: "_webProcessIdentifier") as? NSNumber)?.int32Value ?? 0 }

  func measure(_ label: String) async {
    let shared = pids("com.apple.WebKit.GPU") + pids("com.apple.WebKit.Networking")
    let all = views.map { pid($0) }
    let before = (all + shared).map { usage($0) }
    await wait(sampleSec)
    let after = (all + shared).map { usage($0) }
    var rows: [String] = []
    for (i, p) in (all + shared).enumerated() {
      guard let a = before[i], let b = after[i] else { continue }
      let name = i < all.count ? (i == 0 ? "main" : "extra\(i)") : (i - all.count < pids("com.apple.WebKit.GPU").count ? "gpu" : "net")
      rows.append("{\"p\":\"\(name)\",\"pid\":\(p),\"cpu\":\(String(format: "%.1f", (b.cpu - a.cpu) / sampleSec * 100)),\"mb\":\(String(format: "%.0f", b.mem))}")
    }
    print("{\"tracks\":\(nTracks),\"phase\":\"\(label)\",\"procs\":[\(rows.joined(separator: ","))]}")
    fflush(stdout)
  }

  func key(_ v: WKWebView, _ code: String, _ k: String, meta: Bool = false, shift: Bool = false) async {
    _ = await js(v, "window.dispatchEvent(new KeyboardEvent('keydown', {code: '\(code)', key: '\(k)', metaKey: \(meta), shiftKey: \(shift), bubbles: true}))")
  }

  func run() async {
    let main = make(config, x: 0)
    main.load(URLRequest(url: URL(string: "\(base)/studio")!))
    await wait(6)
    _ = await js(main, """
      const nw = [...document.querySelectorAll('button')].find(b => /new project/i.test(b.textContent));
      nw?.click();
      await new Promise(r => setTimeout(r, 600));
      [...document.querySelectorAll('button')].find(b => /create/i.test(b.textContent))?.click();
    """)
    await wait(6)
    fflush(stdout); print("{\"url\":\"\(main.url?.absoluteString ?? "")\"}")
    for _ in 0..<(nTracks - 1) {
      await key(main, "KeyN", "N", meta: true, shift: true)
      await wait(0.08)
    }
    await wait(4)
    let n = await js(main, "return document.querySelectorAll('.lane.trk:not(.special)').length") as? Int ?? -1
    print("{\"made\":\(n), \"screen\":\"\(NSScreen.main!.frame)\"}")
    await measure("idle")
    await key(main, "Space", " ")
    await wait(2)
    await measure("play")
    await key(main, "Space", " ")
    await wait(1)
    for i in 0..<extras {
      _ = await js(main, "document.querySelector('button.newwin')?.click()")
      await wait(nTracks > 50 ? 20 : 10)
      await measure("idle+\(i + 1)")
    }
    // Afspelen (in de browser rekent het hoofdvenster, extra vensters krijgen playhead en meters).
    await key(main, "Space", " ")
    await wait(2)
    for v in views { print("{\"view\":\(await js(v, "return [document.querySelectorAll('.lane.trk:not(.special)').length, !!document.querySelector('button.play.on'), document.visibilityState, innerWidth].join(' ')") as? String ?? "?")}") }
    await measure("play+\(extras)")
    await key(main, "Space", " ")
    NSApp.terminate(nil)
  }

  func applicationDidFinishLaunching(_ n: Notification) {
    Task { @MainActor in await self.run() }
  }
}

let app = NSApplication.shared
let d = App()
app.delegate = d
app.setActivationPolicy(.regular)
app.run()
