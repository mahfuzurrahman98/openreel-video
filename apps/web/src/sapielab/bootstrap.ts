import "./theme.css";
import { initSapieLabBridge } from "./bridge";

if (typeof document !== "undefined") {
  document.title = "SapieCut — Video Studio by SapieLab";
}

initSapieLabBridge();
