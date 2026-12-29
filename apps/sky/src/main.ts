import "./ui/material";
import { mount } from "svelte";
import "./style.css";
import App from "./App.svelte";
mount(App, { target: document.getElementById("app")! });
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./sky-worker.js", { updateViaCache: "none" })
      .catch(() => {});
  });
}
