import { styleScrollBars, theme, ThemeScrollBars } from "../../core/ui_base";
import * as util from "../../path-controller/util/util";
import type { Screen } from "../FrameManager";

type AnyScreen = Screen<any, any>;

/** Merges the rules of `from` into those of `into`, by selector. */
function mergeStyleRules(into: CSSStyleSheet, from: CSSStyleSheet) {
  const map: Record<string, CSSStyleRule> = {};
  for (const rule of into.cssRules) {
    if (rule instanceof CSSStyleRule) {
      map[rule.selectorText] = rule;
    }
  }

  for (const rule of from.cssRules) {
    if (!(rule instanceof CSSStyleRule)) continue;

    const existing = map[rule.selectorText];
    if (existing) {
      // joined as text, since typed values lose the commas of a list such as background-image
      existing.style.cssText = `${existing.style.cssText} ${rule.style.cssText}`;
    } else {
      into.insertRule(rule.cssText);
    }
  }
}

export function mergeGlobalCSS(
  screen: AnyScreen,
  style: string | CSSStyleSheet | HTMLStyleElement
) {
  return new Promise<void>((accept, reject) => {
    let sheet: CSSStyleSheet | undefined;

    const finish = () => {
      const into = screen.globalCSS.sheet;
      if (!into) {
        screen.doOnce(finish);
        return;
      }

      try {
        mergeStyleRules(into, sheet!);
        accept();
      } catch (error) {
        reject(error);
      }
    };

    if (typeof style === "string") {
      try {
        //stupid firefox
        sheet = new CSSStyleSheet();
      } catch (error) {
        sheet = undefined;
      }

      if (sheet?.replaceSync) {
        sheet.replaceSync(style);
        finish();
      } else {
        const tag = document.createElement("style");
        tag.textContent = style;
        document.body.appendChild(tag);

        const cb = () => {
          if (!tag.sheet) {
            screen.doOnce(cb);
            return;
          }

          sheet = tag.sheet;
          finish();
          tag.remove();
        };

        screen.doOnce(cb);
      }
    } else if (!(style instanceof CSSStyleSheet)) {
      sheet = style.sheet ?? undefined;
      finish();
    } else {
      sheet = style;
      finish();
    }
  });
}

/** The text of the screen's merged rules, which every widget's shadow root gets a copy of. */
export function globalCSSText(screen: AnyScreen) {
  let cssText = "";
  const sheet = screen.globalCSS.sheet;
  if (sheet) {
    for (const rule of sheet.rules) {
      cssText += rule.cssText + "\n";
    }

    window.cssText = cssText;
  }
  return cssText;
}

/** Styles the scrollbars from the theme, if the theme's values changed since the last call. */
export function updateScrollStyling(screen: AnyScreen) {
  const s = theme.scrollbars;
  if (!(s instanceof ThemeScrollBars)) {
    return;
  }

  // s's members are allowed to be undefined, styleScrollBars has defaults
  const key = "" + s.color + ":" + s.color2 + ":" + s.border + ":" + s.contrast + ":" + s.width;

  if (key !== screen._last_scrollstyle_key) {
    screen._last_scrollstyle_key = key;

    screen
      .mergeGlobalCSS(styleScrollBars(s.color, s.color2, s.contrast, s.width, s.border, "*"))
      .catch((error) => util.print_stack(error));
  }
}
