import { afterEach, beforeAll, describe, expect, test } from "vitest";

import { UIBase, iconmanager, theme } from "../scripts/core/ui_base";
import {
  error,
  message,
  warning,
  type NoteFrame,
  type Note,
} from "../scripts/widgets/ui_noteframe";
import type { Screen } from "../scripts/screen/FrameManager";

// A notice's tint comes from the notification theme, and a message carries no mark

// the mark is an icon, and a test has no icon sheet to draw it from
beforeAll(() => {
  Object.assign(iconmanager, { getTileSize: () => 16, setCSS: () => {} });
});

const notification = theme.notification as Record<string, unknown>;
const saved = { ...notification };

afterEach(() => {
  for (const key of ["MessageColor", "WarningColor", "ErrorColor"]) {
    notification[key] = saved[key];
  }
  document.body.innerHTML = "";
});

/** A note frame inside an element that stands in for the screen. */
function frameHost() {
  const host = document.createElement("div");
  const frame = UIBase.createElement("noteframe-x") as unknown as NoteFrame;
  host.appendChild(frame as unknown as Node);
  document.body.appendChild(host);
  return { screen: host as unknown as Screen, frame };
}

function lastNote(frame: NoteFrame) {
  const notes = frame.childWidgets as unknown as Note[];
  return notes[notes.length - 1];
}

describe("notice colours", () => {
  test("each kind of notice takes its colour from the theme", () => {
    notification.MessageColor = "rgba(10,20,30, 1)";
    notification.WarningColor = "rgba(40,50,60, 1)";
    notification.ErrorColor = "rgba(70,80,90, 1)";
    const { screen, frame } = frameHost();

    message(screen, "saved", -1);
    expect(lastNote(frame).color).toBe("rgba(10,20,30, 1)");
    warning(screen, "careful", -1);
    expect(lastNote(frame).color).toBe("rgba(40,50,60, 1)");
    error(screen, "failed", -1);
    expect(lastNote(frame).color).toBe("rgba(70,80,90, 1)");
  });

  test("the library's defaults keep the colours notices had before", () => {
    const { screen, frame } = frameHost();

    message(screen, "saved", -1);
    expect(lastNote(frame).color).toBe("rgba(51,229,25, 1)");
    error(screen, "failed", -1);
    expect(lastNote(frame).color).toBe("rgba(255,0,0, 1)");
  });

  test("a message has no mark, and a warning has one", () => {
    const { screen, frame } = frameHost();

    message(screen, "saved", -1);
    expect(lastNote(frame).mark).toBeUndefined();
    warning(screen, "careful", -1);
    expect(lastNote(frame).mark).toBeDefined();
  });
});
