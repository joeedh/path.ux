// Electron main process for the paint app. It opens the window and answers the IPC
// calls made by path.ux's Electron platform code (scripts/platforms/electron).
const { app, BrowserWindow, ipcMain, dialog, Menu, nativeTheme } = require("electron");
const path = require("node:path");

/** @type {BrowserWindow | undefined} */
let win;

/** Native popup menus that are open, keyed by the renderer's menu id. */
const openMenus = new Map();

// The renderer passes callback keys rather than functions; this runs one of them
function invokeCallback(key, args) {
  if (win && !win.isDestroyed() && typeof key === "string") {
    win.webContents.send("invoke-menu-callback", key, args);
  }
}

// path.ux writes a missing hotkey as the string "undefined"
function cleanAccelerator(accel) {
  if (typeof accel !== "string" || accel === "" || accel === "undefined") {
    return undefined;
  }
  return accel;
}

/** Turns a serialized ElectronMenu (an array of items) into a menu template. */
function buildTemplate(menu) {
  const template = [];

  for (const item of Array.from(menu ?? [])) {
    if (!item) {
      continue;
    }

    const entry = {
      label  : item.label ?? "",
      toolTip: item.tooltip,
    };

    if (item.submenu) {
      entry.submenu = buildTemplate(item.submenu);
    } else {
      const accelerator = cleanAccelerator(item.accelerator);
      if (accelerator) {
        entry.accelerator = accelerator;
        entry.registerAccelerator = false;
      }

      const key = item.click;
      entry.click = () => invokeCallback(key, []);

      // the renderer draws each icon to a PNG file and sends its path
      if (typeof item.icon === "string") {
        entry.icon = item.icon;
      }
    }

    template.push(entry);
  }

  return template;
}

function buildMenu(menu) {
  try {
    return Menu.buildFromTemplate(buildTemplate(menu));
  } catch (error) {
    // An accelerator Electron cannot parse fails the whole menu; drop them all and retry
    console.warn("menu build failed, retrying without accelerators:", error.message);
    const strip = (items) =>
      items.map((entry) => {
        const copy = { ...entry };
        delete copy.accelerator;
        if (copy.submenu) {
          copy.submenu = strip(copy.submenu);
        }
        return copy;
      });
    return Menu.buildFromTemplate(strip(buildTemplate(menu)));
  }
}

function sendNativeTheme() {
  if (win && !win.isDestroyed()) {
    win.webContents.send("nativeTheme", {
      themeSource        : nativeTheme.themeSource,
      shouldUseDarkColors: nativeTheme.shouldUseDarkColors,
    });
  }
}

ipcMain.handle("show-open-dialog", async (event, args, thenKey, catchKey) => {
  try {
    const result = await dialog.showOpenDialog(win, args);
    invokeCallback(thenKey, [result]);
  } catch (error) {
    invokeCallback(catchKey, [String(error)]);
  }
});

ipcMain.handle("show-save-dialog", async (event, args, thenKey, catchKey) => {
  try {
    const result = await dialog.showSaveDialog(win, args);
    invokeCallback(thenKey, [result]);
  } catch (error) {
    invokeCallback(catchKey, [String(error)]);
  }
});

ipcMain.handle("popup-menu", (event, menu, x, y, closeKey) => {
  const nativeMenu = buildMenu(menu);
  const id = menu?._ipcId;

  if (id !== undefined) {
    openMenus.set(id, nativeMenu);
  }

  nativeMenu.popup({
    window: win,
    x     : Math.round(x),
    y     : Math.round(y),
    callback() {
      openMenus.delete(id);
      invokeCallback(closeKey, []);
    },
  });
});

ipcMain.handle("close-menu", (event, id) => {
  const nativeMenu = openMenus.get(id);
  if (nativeMenu) {
    openMenus.delete(id);
    nativeMenu.closePopup(win);
  }
});

ipcMain.handle("set-menu-bar", (event, menu) => {
  Menu.setApplicationMenu(buildMenu(menu));
});

ipcMain.handle("nativeTheme", () => {
  sendNativeTheme();
});

ipcMain.handle("nativeTheme.setThemeSource", (event, source) => {
  nativeTheme.themeSource = source;
  sendNativeTheme();
});

nativeTheme.on("updated", sendNativeTheme);

function createWindow() {
  win = new BrowserWindow({
    width         : 1400,
    height        : 900,
    minWidth      : 640,
    minHeight     : 480,
    title         : "Paint",
    webPreferences: {
      // path.ux's Electron platform code calls require("electron") and require("fs")
      nodeIntegration : true,
      contextIsolation: false,
      sandbox         : false,
    },
  });

  win.loadFile(path.join(__dirname, "electron_app.html"));
  win.on("closed", () => {
    win = undefined;
  });
}

app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  app.quit();
});
