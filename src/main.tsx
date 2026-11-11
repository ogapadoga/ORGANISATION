import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { ImageViewer } from "./features/image-viewer/ImageViewer";
import "./styles/minimal-ui.css";
const isViewer = new URLSearchParams(window.location.search).has("viewer");
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>{isViewer ? <ImageViewer /> : <App />}</React.StrictMode>,
);
