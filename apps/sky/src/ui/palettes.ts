export const palettes = [
  { name: "Violet", light: "#6442d6", dark: "#9f86ff", detail: "#b448cc" },
  { name: "Blue", light: "#005bb8", dark: "#a6c8ff", detail: "#008c9e" },
  { name: "Teal", light: "#00685e", dark: "#73daca", detail: "#4870ae" },
  { name: "Green", light: "#436621", dark: "#a8d782", detail: "#008678" },
  { name: "Amber", light: "#875100", dark: "#ffba68", detail: "#be5551" },
  { name: "Rose", light: "#a42e5b", dark: "#ffacc6", detail: "#9259b0" },
] as const;

export function paletteFor(name: string) {
  return palettes.find((item) => item.name === name) ?? palettes[0];
}
