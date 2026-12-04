// Muis per handeling (stap 9c van docs/regions-ux.md). Alleen Engels, zoals de rest van de app.
export const MOUSE = {
  title: "Mouse",
  hint: "Keys you hold while dragging in the timeline",
  template: "From",
  never: "Never",
  clash: "Same keys as Razor area",
  actions: {
    free: "Drag off the grid",
    slip: "Slip contents in a region",
    stretch: "Stretch at a region edge",
    razor: "Razor area",
    razorAdd: "Add another razor area",
  } as Record<import("@/lib/mouseMods").MouseAction, string>,
};
