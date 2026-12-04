import { APP_INSTALL_WORDS } from "@vibefield/contracts";
import type { AppMenuItem } from "../app-menu-model";

// IN-4 (2026-12-03) — an installed app's menu bar, as data (app-menu-model's precedent: the adapter in electron.ts only
// builds it). It is the app's own and holds nothing of VibeField's: the app's name with About, Hide and Quit, View with
// Reload, File with Close, and the standard Edit and Window menus (a page without Edit cannot paste on a Mac). Every
// role acts on the installed app, never on VibeField (Electron's AppShimHost.setApplicationMenu); About shows the app's
// own panel, its Info.plist's name and the line that VibeField runs it. Words: DESIGN.md §9, "Install as App".

export interface InstalledAppMenuActions {
  /** reload the app's page in its window */
  reload(): void;
}

export function installedAppMenu(name: string, actions: InstalledAppMenuActions): AppMenuItem[] {
  return [
    {
      label: name,
      submenu: [
        { role: "about" },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    { label: APP_INSTALL_WORDS.menuFile, submenu: [{ role: "close" }] },
    { role: "editMenu" },
    {
      label: APP_INSTALL_WORDS.menuView,
      submenu: [
        {
          id: "installed-app-reload",
          label: APP_INSTALL_WORDS.menuReload,
          accelerator: "CommandOrControl+R",
          click: actions.reload,
        },
      ],
    },
    { role: "windowMenu" },
  ];
}
