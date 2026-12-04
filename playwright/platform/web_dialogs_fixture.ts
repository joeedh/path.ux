import { getWebFilters, platform } from "../../scripts/platforms/web/web_api";
import { FileDialogArgs, FilePath } from "../../scripts/platforms/platform_base";

const webDialogs = { platform, getWebFilters, FileDialogArgs, FilePath };

declare global {
  interface Window {
    webDialogs: typeof webDialogs;
  }
}

window.webDialogs = webDialogs;
