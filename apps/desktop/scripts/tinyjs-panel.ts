// What TinyJS lacks for backend/panel.ts to open the panel in the right place
// and at once:
// - a click says where the icon was, instead of leaving that to a question
//   asked afterwards, which macOS doesn't always answer
// - a click says whether its own press already closed the panel. The press
//   takes the keyboard from the panel, which hides; the release is the click,
//   and must not open it again
// - tray.position() says whether the icon can be seen
// - the panel's page stays awake while it's hidden. WebKit suspends a page four
//   minutes after it was last seen and hides what it had drawn, so the panel
//   opened empty for a moment
// Remove this when pinned TinyJS covers these.
import { replaceOnce } from "./replace-once.ts";

const clickHelpers = `// --- Teneo: what a click on the menu bar icon was

// When the mouse button last went down, in seconds since the Mac started
static double tiny_last_press() {
  return [NSProcessInfo processInfo].systemUptime -
         CGEventSourceSecondsSinceLastEventType(
             kCGEventSourceStateCombinedSessionState, kCGEventLeftMouseDown);
}

// The press that took the keyboard from the main window; -1 when none did
static double g_main_blur_press = -1;

static void tiny_main_resigned_key() {
  g_main_blur_press =
      ([NSEvent pressedMouseButtons] & 1) ? tiny_last_press() : -1;
}

static std::string tiny_rect_json(NSRect f) {
  CGFloat top = NSMaxY([[NSScreen screens][0] frame]);
  char buf[128];
  std::snprintf(buf, sizeof(buf),
                "{\\"x\\":%d,\\"y\\":%d,\\"width\\":%d,\\"height\\":%d}",
                (int)f.origin.x, (int)(top - NSMaxY(f)), (int)f.size.width,
                (int)f.size.height);
  return buf;
}

static std::string tiny_tray_click_json(id sender, NSEvent *ev) {
  NSWindow *icon = [(NSView *)sender window];
  NSRect rect = icon ? icon.frame : NSZeroRect;
  CGEventRef raw = ev && ev.type == NSEventTypeLeftMouseUp ? ev.CGEvent : NULL;
  if (raw) {
    CGPoint at = CGEventGetLocation(raw);
    NSPoint p =
        NSMakePoint(at.x, NSMaxY([[NSScreen screens][0] frame]) - at.y);
    // Each display draws its own copy of the icon and the frame is only one's:
    // on another, the click itself says where the icon is
    if (!NSPointInRect(p, NSInsetRect(rect, -2, -2))) {
      for (NSScreen *screen in [NSScreen screens]) {
        if (!NSPointInRect(p, NSInsetRect(screen.frame, -2, -2)))
          continue;
        CGFloat bar = MAX(NSMaxY(screen.frame) - NSMaxY(screen.visibleFrame),
                          [NSStatusBar systemStatusBar].thickness);
        rect = NSMakeRect(p.x, NSMaxY(screen.frame) - bar, 0, bar);
        break;
      }
    }
  }
  bool closing = g_main_blur_press >= 0 &&
                 std::fabs(tiny_last_press() - g_main_blur_press) < 0.02;
  return std::string("{\\"rect\\":") +
         (NSHeight(rect) > 0 ? tiny_rect_json(rect) : "null") +
         ",\\"closing\\":" + (closing ? "true" : "false") + "}";
}

`;

/** native/launcher-macos.cc */
export function patchLauncherPanel(source: string): string {
  let patched = replaceOnce(
    source,
    "@implementation TinyMenuTarget\n",
    `${clickHelpers}@implementation TinyMenuTarget\n`,
  );
  patched = replaceOnce(
    patched,
    `  sock_write_line("TRAYCLICK");\n`,
    `  sock_write_line("TRAYCLICK " + tiny_tray_click_json(sender, ev));\n`,
  );
  patched = replaceOnce(
    patched,
    "                  bool moved = n.name == NSWindowDidMoveNotification;\n",
    `                  bool moved = n.name == NSWindowDidMoveNotification;
                  if (id == "main" &&
                      n.name == NSWindowDidResignKeyNotification)
                    tiny_main_resigned_key();
`,
  );
  patched = replaceOnce(
    patched,
    `  if (WKWebView *wv = webview_for_id(g_w, "main"))
    apply_webview_prefs(wv.configuration);
`,
    `  if (WKWebView *wv = webview_for_id(g_w, "main")) {
    apply_webview_prefs(wv.configuration);
    wv.configuration.preferences.inactiveSchedulingPolicy =
        WKInactiveSchedulingPolicyNone;
  }
`,
  );
  return replaceOnce(
    patched,
    `                      "{\\"x\\":%d,\\"y\\":%d,\\"width\\":%d,\\"height\\":%d}",
                      (int)f.origin.x, (int)(sTop - NSMaxY(f)),
                      (int)f.size.width, (int)f.size.height);
        json = buf;
      }
    } else if (req->what == "debug:tray") {`,
    `                      "{\\"x\\":%d,\\"y\\":%d,\\"width\\":%d,\\"height\\":%d,"
                      "\\"visible\\":%s}",
                      (int)f.origin.x, (int)(sTop - NSMaxY(f)),
                      (int)f.size.width, (int)f.size.height,
                      g_status_item.button.window.occlusionState &
                              NSWindowOcclusionStateVisible
                          ? "true"
                          : "false");
        json = buf;
      }
    } else if (req->what == "debug:tray") {`,
  );
}

/** runtime/bridge.js */
export function patchBridgePanel(source: string): string {
  return replaceOnce(
    source,
    `        } else if (line === 'TRAYCLICK') {
          push('trayclick', {});
          fire('onTray', onTray, null, app);`,
    `        } else if (line.startsWith('TRAYCLICK ')) {
          push('trayclick', {});
          fire('onTray', onTray, null, app, JSON.parse(line.slice(10)));`,
  );
}
