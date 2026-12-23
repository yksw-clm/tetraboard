import { installClientErrors } from "./capture";

installClientErrors(window, { route: window["__tbRoute"] || "" });
