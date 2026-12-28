import { buildLabel } from "virtual:build-info";

document.documentElement.dataset.buildLabel ??= buildLabel;
