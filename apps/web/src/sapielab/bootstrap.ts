import "./theme.css";
import { initSapieLabBridge } from "./bridge";

if (typeof document !== "undefined") {
  document.title = "SapieLab Video Studio";
}

initSapieLabBridge();
