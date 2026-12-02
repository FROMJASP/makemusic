// De devlog: wat er nieuw is, voor wie OhMyDAW gebruikt. Nieuwste bovenaan.
// Schrijf het voor muzikanten, niet voor programmeurs; zet bij een nieuwe feature
// hier een regel bij.

export interface DevlogEntry {
  date: string; // JJJJ-MM-DD
  version?: string;
  title: string;
  items: string[];
  /** Beeld bij de regel: plaatjes en korte stille video's (lus), uit public/devlog/. Maken met scripts/devlog-media.mjs. */
  media?: { src: string; alt: string; caption?: string }[];
}

export const DEVLOG: DevlogEntry[] = [
  {
    date: "2026-12-02",
    version: "0.23.0",
    title: "Automation",
    items: [
      "Right-click a track header and choose Show automation. A lane opens under the track with a line for its volume. Pick Pan or any setting of the effects on that track (EQ, compressor, delay, limiter) in the lane.",
      "Click to add a point, drag it to move it (Alt ignores the grid, Shift moves finely), double-click to remove it. Ctrl/Cmd+Z undoes a whole drag at once.",
      "The master has a volume line too: right-click the master and choose Show automation. Its line runs right in the master lane.",
      "What you draw sounds the same while you play, in your export and in your stems, sample for sample.",
      "The size and tone of the reverb cannot be automated yet.",
    ],
    media: [{ src: "/devlog/automation.mp4", alt: "A volume line drawn under a track with four points, one dragged higher, then a pan line from left to right", caption: "Draw a swell, then pan it across." }],
  },
  {
    date: "2026-12-02",
    title: "Your toolbar, your way",
    items: [
      "Right-click an empty spot in the toolbar and choose Customize toolbar (also under View). You see the toolbar itself: click a control to hide it or bring it back.",
      "Drag the controls around in that window: Play, Record and Loop on the left and the tempo in the middle, or any order you like. A line shows where it lands.",
      "Put the toolbar at the top, the bottom, or down the left or right side: pick it in the same window, or grab an empty spot and drag it to an edge. Play, Record and Loop stay in the middle.",
      "The toolbar is one consistent set of controls now, with icon buttons for the transport and Count In. Click TAP in time with the music; the tempo is set when you stop.",
      "Your toolbar is part of your layout, so it follows you to another computer when you are signed in.",
    ],
    media: [{ src: "/devlog/toolbar.png", alt: "The Customize toolbar window: the toolbar with the grid and Tap greyed out, and four small screens for Top, Bottom, Left and Right", caption: "Click what you do not need; it turns grey." }],
  },
  {
    date: "2026-12-02",
    version: "0.22.0",
    title: "Project files open OhMyDAW",
    items: [
      "A .ohmydaw project file now shows the OhMyDAW icon in Finder and Explorer, and double-clicking it opens the project, also when OhMyDAW is already running.",
    ],
  },
  {
    date: "2026-12-02",
    version: "0.21.0",
    title: "Low Latency Mode for tight monitoring",
    items: [
      "Right-click Record and turn on Low Latency Mode (or press Ctrl/Cmd+Alt+L). The engine restarts with the smallest buffer your interface accepts, and what you hear while monitoring runs at most one buffer behind your playing.",
      "The menu shows the real round trip in milliseconds. While it is on, an orange LL sits next to the Record button; click it to turn it off.",
      "Monitoring never goes through reverb, delay or a limiter, so effects add no delay to what you hear, and your take is recorded clean.",
      "If your interface does not accept a smaller buffer, the LL is outlined and Setup > Audio tells you. On Windows, the ASIO driver usually goes lowest.",
      "The switch is also under Setup > Audio, and it is kept per computer, not in your project.",
    ],
    media: [
      { src: "/devlog/low-latency.png", alt: "The Record menu with Low Latency Mode checked and the round trip below it", caption: "One switch, with the round trip right under it." },
    ],
  },
  {
    date: "2026-12-02",
    version: "0.20.0",
    title: "Always recording: listen back before you keep it",
    items: [
      "Always recording now looks like what it is: a system track with a red recording light that slowly pulses while it keeps your inputs, darker than your own tracks.",
      "Select a piece and press Space (or the small play button on it) to hear it, straight from what was captured, without touching your song. A playhead runs through the piece; select again and it starts from there.",
      "Scroll over the track to go back and forth through the minutes it keeps (Shift for fine steps). Over a selection the hand cursor shows you can drag it onto a track.",
    ],
    media: [
      { src: "/devlog/capture-hear.png", alt: "A selected piece in the Always recording track with its play button and playhead", caption: "Select, press Space, hear it. Then drag it onto a track." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Smoother zoom, drag tracks anywhere, green groups",
    items: [
      "Zooming glides instead of jumping, and the bar under your mouse stays where it is.",
      "Drag a track by its name in the Edit window to move it; a line shows where it lands.",
      "Click the scroll wheel once and move the mouse to scroll the Edit window (click again to stop), or hold it and drag.",
      "Groups are green, like an aux in other DAWs. The Click track has its own look, and its settings are under a right-click on it.",
      "The toolbar is calmer: Edit and Mix on the left, a grid menu, tempo and TAP in one box. The key moved to the Key panel.",
      "Faders have one bar: the cap rides on the meter.",
    ],
  },
  {
    date: "2026-12-02",
    version: "0.19.0",
    title: "Tape mode: record slow, play it back fast",
    items: [
      "Right-click the tempo and turn on Tape mode (varispeed). Now your recordings behave like tape: record a hard part at a slow tempo, raise the tempo, and it plays back faster and higher, right on the bars where you played it. Lower the tempo and it gets slower and deeper.",
      "A TAPE label next to the tempo shows it's on; click it to turn tape mode off. It's saved with your project.",
      "Every recording keeps the tempo it was recorded at, so you can mix takes from different tempos. Speed goes from a quarter to four times the original.",
      "It sounds the same when you play, export or bounce stems. The speed change uses a high-quality resampler (no zipper or aliasing when you speed up), in the app's own engine and in the export.",
    ],
    media: [
      { src: "/devlog/tape.mp4", alt: "Turning on Tape mode from the tempo menu and dragging the tempo up; the recording stays on its bars", caption: "Tape mode on, tempo up: the riff stays on its bars and plays faster." },
    ],
  },
  {
    date: "2026-12-02",
    title: "A cleaner toolbar, a mixer you can rearrange",
    items: [
      "The toolbar is one low row: zoom, grid and tempo on the left, the transport and your position in the middle, Click and Count In on the right.",
      "In the Mix window, drag a channel by its name to move it. Click to select, Shift or Ctrl/Cmd to select more, then Ctrl/Cmd+G to group them, just like in the Edit window.",
      "Shift-click in the Edit window selects everything between where you clicked before and now, across tracks.",
      "Select a track and press Backspace or Delete to remove it; Undo brings it back. Add a track from the empty space under your tracks (double-click or right-click) or the + in the mixer.",
      "Groups look like one block, the time ruler sits at the bottom like in Ableton, and scrollbars are slim, without arrows.",
      "Your project grows with you: drag a region or drum block past the end and the song gets longer, so playback and export carry on.",
      "Shift- or Ctrl/Cmd-click regions and drum blocks to select several, even on different tracks. Drag one and the rest moves along; Delete removes them all, Undo brings them back.",
      "Right-click a track to duplicate it: with the same settings (effects, fader, pan, input, group, color) and empty, or with its regions and drum blocks too.",
    ],
  },
  {
    date: "2026-12-01",
    title: "Waveforms in dB",
    items: [
      "Waveforms are now drawn in dB by default, like the Power view in Pro Tools: a guitar at -12 dB fills most of the clip instead of a thin line, so you see what you recorded. View > Waveforms in dB switches back to linear.",
      "OhMyDAW doesn't record quieter than other DAWs: the engine takes your interface's signal one to one, with no automatic gain.",
    ],
  },
  {
    date: "2026-12-01",
    version: "0.18.0",
    title: "Delete without fear, clean up when you want",
    items: [
      "Deleting a track, a group or a take no longer asks if you're sure, because nothing is lost: Undo (in the message, or Ctrl/Cmd+Z) brings back everything at once, audio, regions, effects and all.",
      "Right-click a group: delete just the group (its tracks stay) or the group with its tracks. Select several tracks to delete them together.",
      "Setup > Clean up unused audio removes recordings your project no longer uses, for good, when you decide. It shows what goes and how long it is. Hidden takes and the app's raw recordings are optional.",
    ],
  },
  {
    date: "2026-12-01",
    title: "Hide tracks, H to peek",
    items: [
      "Every row in the Tracks list has an eye: hide a track, the Click, the Master or Always recording. Hidden tracks stay in the list in grey.",
      "Press H to see hidden tracks for a moment (dimmed), and H again to hide them. Shift+H hides or shows the selected tracks.",
      "Select several tracks and drag the height of one: they all follow.",
      "Press the scroll wheel and drag to move around the Edit window.",
      "Grid off now looks different from a 1 bar grid: off shows faint bar lines, on shows clear lines at the grid.",
      "The track headers lost the grey text next to the name.",
    ],
  },
  {
    date: "2026-12-01",
    version: "0.17.0",
    title: "Always recording: keep what you played without pressing record",
    items: [
      "OhMyDAW now keeps listening to the inputs your tracks use, also when you are not recording. A strip under the Edit window shows the waveform of the last 10 minutes.",
      "Played something good without pressing record? Drag over it in the strip to select it, then drag it onto a track. It becomes a normal take, with two extra seconds before it so you can stretch the region to the left.",
      "Enter puts the selected piece on the selected track at the cursor. Scroll over the strip to go back in time, Ctrl/Cmd + scroll to zoom.",
      "Right-click the strip to keep 5, 10, 30 or 60 minutes, or turn it off. Older minutes are removed by themselves; 10 minutes of one input is about 115 MB on disk. View > Always recording hides or shows it.",
      "Needs the desktop app 0.17.0 or newer.",
    ],
  },
  {
    date: "2026-12-01",
    title: "Cleaner track headers, master at the bottom, reorder tracks",
    items: [
      "Track headers are redesigned for every height: one row when a track is small, two rows with pan and a tall fader at normal height, and a third row with your inserts when it is large.",
      "The input, the takes and the track info each look different now, so you can tell a menu from a button at a glance.",
      "Right-click a track header and choose Customize track headers: you see a track at four sizes, hidden parts are grey, and a click shows or hides them. Each part says what it does.",
      "The master is a track at the bottom of the Edit window, like in Ableton. Drag its top edge to make it taller.",
      "Drag tracks in the Tracks list to change their order; the tracks in the Edit window move along. Drop a track between the members of a group to add it to that group.",
      "The Tracks list has a search field. Click a track in the list and the Edit window scrolls to it.",
      "Drag the edge of the Tracks list or the right-hand panel to make it wider or narrower; double-click for the default.",
      "Scroll over any fader to move it (Shift for fine steps). Groups show the regions of their tracks, also when the group is closed.",
      "Faders look like faders now: a chrome cap on a thin slot, with the meter right next to it.",
      "Edit and Mix are one switch at the top right. Want the Mix on a second screen? Right-click the switch, or View > Mix in its own window.",
    ],
    media: [
      { src: "/devlog/tracks-reorder.mp4", alt: "Dragging tracks in the Tracks list; the tracks in the Edit window move along", caption: "Drag tracks in the list, the Edit window follows." },
      { src: "/devlog/faders.jpg", alt: "The Mix window with chrome faders and meters", caption: "New faders in the Mix window." },
      { src: "/devlog/track-headers.jpg", alt: "The Customize track headers window with a track at four sizes", caption: "Customize track headers: click a part to show or hide it." },
      { src: "/devlog/master-bottom.jpg", alt: "The Edit window with the master track at the bottom", caption: "The master sits at the bottom of the Edit window." },
      { src: "/devlog/edit-mix.jpg", alt: "The Edit and Mix switch with its right-click menu", caption: "Edit | Mix, with the Mix in its own window one right-click away." },
    ],
  },
  {
    date: "2026-12-01",
    title: "Split drum blocks, every project in a folder",
    items: [
      "Split (Mod+E) now works on drum blocks too: on the cursor, or on both ends of a time selection. Each part keeps playing the pattern from where it was, so nothing changes in what you hear. The block's right-click menu has Split as well.",
      "Trimming the start of a drum block keeps the pattern in place instead of starting it over.",
      "In the app, projects only open from a folder. Older projects stay listed on Projects with the arrow to move them into a folder; open one and OhMyDAW offers to move it first.",
    ],
  },
  {
    date: "2026-12-01",
    version: "0.16.0",
    title: "Faster loading from project folders, exports in Bounces",
    items: [
      "Takes in a project folder go straight from disk into the audio engine, so long recordings are ready sooner.",
      "Export in a project folder saves to its Bounces folder and shows it in Finder or Explorer.",
      "Older projects can move into a folder: the arrow next to a project on Projects, or Move all to folders. Their audio comes along from this computer; the old project stays where it was.",
    ],
  },
  {
    date: "2026-12-01",
    version: "0.15.0",
    title: "Projects are folders",
    items: [
      "A new project is now a folder on your computer, like in Pro Tools or Logic: the project file, an Audio Files folder with your takes as WAV, Bounces, and Session File Backups with the last 20 versions.",
      "Want a project on another computer? Put the folder in Dropbox, iCloud, OneDrive or on a drive. Your audio travels with it.",
      "Projects has Open... and your recent projects. New projects go to Music/OhMyDAW on a Mac and Documents/OhMyDAW on Windows; Change... picks another place.",
      "If a project is open on another computer, OhMyDAW tells you before you open it here too.",
    ],
  },
  {
    date: "2026-12-01",
    version: "0.14.0",
    title: "Sign in through your browser, sample rate per project",
    items: [
      "Continue with Google or Discord now opens your own browser, where your saved sign-in and passkeys work. Confirm the code the app shows and OhMyDAW signs you in.",
      "A new project asks for its name and sample rate (44.1, 48, 88.2 or 96 kHz). Your audio interface switches to that rate when you open the project. Key, tempo and sections you set in the project itself.",
      "The Projects window says more clearly what an account does: it keeps your project settings (tracks, edits, mix, plug-ins); your audio always stays on this computer.",
      "Fixed: opening a project in the Mac app could show an error screen.",
      "Preferences is tidier: layout settings live under View > Customize layout.",
    ],
  },
  {
    date: "2026-12-01",
    version: "0.13.0",
    title: "Steadier updates, separate and a fixed ruler bar",
    items: [
      "Updates no longer show a bare server error: the app waits for the new version and shows its own screen meanwhile.",
      "Cmd/Ctrl+E with a time selection cuts it out as its own region on every track, like Separate in Pro Tools.",
      "The rulers and the master stay at the top while you scroll through your tracks.",
      "Right-click Grid to turn the grid off (and again to turn it back on). I shows or hides the inspector.",
      "Select several tracks with Shift-click or Ctrl/Cmd-click and group them with Ctrl/Cmd+G. A new group asks for a name right away, with quick picks like Drums, Bass and Guitars.",
      "The fader is volume and meter in one, in the track headers and the mixer. Right-click it for Peak, RMS, Peak + RMS or VU metering and how long the peak line holds.",
      "One play button: it turns into stop while playing or recording.",
      "Plug-in windows can be dragged anywhere and open where you left them.",
      "Play starts right away after a while of not touching anything.",
      "Fixed: selecting a track could make it jump in size, and small tracks jumped back to a bigger size.",
    ],
  },
  {
    date: "2026-11-30",
    version: "0.12.0",
    title: "Groups",
    items: [
      "Group tracks: put all your drum mics (or backing vocals, or guitars) in one group with its own fader, pan, mute, solo, phase and inserts. Add one with + > Group track, or right-click a track > New group with this track.",
      "Members play into their group and the group plays to the master, in the Edit window, the Mix window, the native engine and the export. Fold a group to hide its tracks.",
      "Soloing a group plays all its tracks; soloing a track keeps its group open.",
      "Hide the track list or the side panel with the small arrow in their header; a thin edge brings them back.",
      "Click and Chord guide can be made taller or shorter like every track.",
      "Wider faders in the mixer.",
      "Smart tool on regions, like Pro Tools: the pointer shows what you can do. Top corners fade, top middle sets the region volume, the upper half selects time, the lower half moves, the edges trim.",
      "Double-click a group to fold or unfold it.",
      "Hotkeys to show or hide the track list, inspector and side panel (set your own under Setup > Hotkeys).",
      "Choose how you record (right-click the record button): a new take each time, or replace what was there. Replaced takes are hidden, never deleted.",
      "An armed track shows what plays back during playback, and its input while stopped or recording.",
      "Grab a panel by its header (Tracks, Inspector or the side panel tabs) and drag it: it follows your mouse and the other panels slide aside to make room.",
      "Meters that move like a real console: instant attack, a steady fall, a peak line that holds for a moment and a clip light you can click away.",
      "Narrower, tidier track headers on a two-row grid, and tracks down to 24 pixels high (the header folds into one row).",
      "Every track header has a pan knob and a vertical fader with the meter running through it, growing with the track height. Low tracks get a horizontal bar.",
      "The chords are a ruler now, not a track with sound. Right-click any ruler to choose which rulers you see; the ruler names are gone.",
      "Give the click track its own color.",
      "The master sits above the track headers, with its fader and meter. It grows with the rulers you show.",
      "Every ruler can be hidden, Bars|Beats too, as long as one stays. The loop bar moves to the top ruler you have.",
      "No more browser pop-ups or browser lists: questions and every dropdown are OhMyDAW's own now.",
      "The smart pointer works on drum clips too (move, select time, set the start or the length) and on take lanes (a marker: drag to put those bars in your comp).",
      "Bigger insert slots in the track headers.",
      "Vertical edit (View > Vertical edit): tracks side by side at the top with their faders and meters, and time running down the screen with the playhead moving along.",
      "Menus and windows always open inside the screen, wherever your panels are.",
    ],
  },
  {
    date: "2026-11-30",
    version: "0.11.0",
    title: "Phase, faders in the track headers, your own buttons",
    items: [
      "Phase invert (Ø) on every track: for two mics on one source, or a bass DI with its amp. It works for playback, monitoring and export.",
      "Drag the volume and pan of a track right in its track header. Shift for fine, double-click to reset.",
      "Choose which buttons and fields every track header shows, in View > Customize layout.",
      "Bigger buttons on the tracks, lined up on one grid.",
      "Right-click a track button for more: solo safe, solo only this track, mute all others, record safe, arm all, monitor only this track.",
      "Right-click an empty spot in a track header to choose what every track header shows, or to flip the phase of that track.",
      "The take count opens the take lanes itself, with a small arrow when a track has several takes.",
    ],
  },
  {
    date: "2026-11-30",
    version: "0.10.2",
    title: "Make OhMyDAW yours",
    items: [
      "Customize the layout: show or hide the track list, the inspector and the side panel, and put each of them on the left or the right. Drag them in View > Customize layout.",
      "Track headers on the left like Pro Tools, or on the right like Ableton. Start from a Pro Tools, Logic or Ableton layout and change what you like.",
      "Pick an accent color for buttons and selections. The default is a calm neutral.",
      "Your layout follows your account to every computer, and you can export it to a file and import it anywhere, also offline.",
      "Recording starts exactly at the playhead. What you play during the count-in (and an optional pre-roll) is kept, hidden before the region: drag its left edge out to get that intro back.",
      "Fixed: a take could land seconds too late and miss its start.",
      "Selected regions no longer get a white outline, and clips stay under the track headers when you scroll.",
      "Slightly larger track headers and buttons, bigger inserts in the mixer, and roomier menus.",
      "Show the inserts in the track headers of the Edit window, like Pro Tools (View > Inserts in track headers).",
      "Track names stay readable on every track color.",
    ],
  },
  {
    date: "2026-11-30",
    version: "0.10.0",
    title: "A second screen for the mixer",
    items: [
      "Open the Mix window in its own window and put it on another screen. Faders, pan, solo, mute, arm and meters stay in sync, and the transport keys work from there too.",
      "Give every track its own color.",
      "Double-click a fader to reset it to 0 dB, or a pan knob to center it.",
      "Grid lines follow the grid: beats or eighths between the bar lines.",
      "The mouse wheel scrolls through time over the clips and through tracks over the track headers.",
      "The inspector: the channel strip of the selected track on the left of the Edit window, like Logic.",
      "Selections follow the grid, or are free with the grid off. A box at the top shows the start, end and length of what you selected.",
      "Click and the click track's mute are one switch.",
    ],
  },
  {
    date: "2026-11-30",
    version: "0.9.0",
    title: "Hear every track you record",
    items: [
      "Input monitoring on as many tracks as you like at once, each with its own fader, pan and mute, through the native engine.",
      "Pro Tools hotkeys: T and R zoom, B separates, F fades. Your own hotkey sets get new template keys automatically.",
      "Choose your mouse pointer under Setup > Preferences.",
    ],
  },
  {
    date: "2026-11-30",
    version: "0.8.0",
    title: "Takes, comps and one title bar",
    items: [
      "Open a track's takes below it and comp them by dragging over bars, like in Logic. Hide takes you don't need without deleting them.",
      "Several comps per track, to try out different versions.",
      "Turn rulers on and off, drag a loop in the ruler, and see when Click or Count In only work while recording.",
      "One bar at the top of the window instead of two.",
    ],
  },
  {
    date: "2026-11-30",
    version: "0.5.0",
    title: "Our own audio engine",
    items: [
      "Playback and recording run on OhMyDAW's own engine, written in Rust, straight to your audio interface: ASIO on Windows, Core Audio on Mac, ALSA and JACK on Linux.",
      "Drums, the chord guide and effects play through the engine too, and every sound is checked automatically against the export.",
      "No account needed: your projects stay on your computer. Sign in to keep them in your account as well.",
      "A sample browser for your own folders: listen, then drag a sample onto a track.",
    ],
  },
];
