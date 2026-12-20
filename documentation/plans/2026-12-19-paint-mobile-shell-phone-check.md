# The touch shell on a real phone: what to check

For stage 12 of [the touch shell plan](2026-12-18-paint-mobile-shell.md). It covers what came after
the owner's last phone check: the two additions and stages 7 to 11. Playwright has driven all of it
in Chrome's phone emulation.

## The owner's check (2026-12-20)

A Samsung Galaxy phone with Chrome and the three-button navigation bar. The owner tried these, not
every line below:

- Back closed a slider's panel, then its sheet. After ten rounds of opening and closing a sheet, one
  Back left the page.
- The marking menu, the selection's actions, the command sheet and the file names worked.
- Turning the phone closes the keyboard. Chrome does this on any page, as the stage 5 plan records.
- The help picker showed nothing on the words of the bottom bar's tiles. Fixed, and checked again on
  the phone.
- Not tried: the edge gesture for Back, since this phone uses the button.

## Setting up

- `pnpm run build`, then `pnpm serv 5050`.
- Connect the phone with USB debugging on. The plan's section "How the shell is checked on a real
  Android phone" says how to forward the port.
- Open `http://localhost:5050/paint/index.html`. A finger as the first pointer picks the touch shell.

## The two additions

- [ ] Radius and Strength in the context row show their names and values in full, and a tap opens the
      slider's panel.
- [ ] The brush rows in the picker show a dot for the brush's size and colour, and can be told apart.

## The selection's actions (stage 7)

- [ ] Draw a rectangle and select it. The context row becomes the action bar.
- [ ] Each action does what its word says, and Undo takes it back.
- [ ] More opens above the main bar and scrolls. The nudges leave it open, and the other commands
      close it.
- [ ] A dim action shows its reason above the finger.

## The command sheet (stage 8)

- [ ] The button at the top left opens it. The list scrolls smoothly, also from a finger on a row,
      and such a scroll runs nothing.
- [ ] Tapping the search field brings the keyboard up, and the list stays readable above it.
- [ ] Typing `png` leaves Export PNG.
- [ ] A star pins a command, and the pin is there after a reload.
- [ ] With unsaved changes, New and Open ask first, and the question is easy to read and answer.
- [ ] Open shows Chrome's file chooser, and a .pxpaint file can be picked in it.

## Back (stage 9)

This needs the phone most. Chrome decides whether Back may be caught, and the emulation cannot show it.

- [ ] Open Properties, then a slider's panel. Back closes the panel, then the sheet. The next Back
      leaves the page.
- [ ] The same with the edge gesture, if the phone uses gestures rather than a button.
- [ ] Back closes the command sheet, the tool picker and More. On the question it acts as Cancel.
- [ ] Open and close a sheet ten times, then press Back once. It leaves the page.

## The marking menu (stage 10)

- [ ] A tap on the tool tile still opens the picker.
- [ ] A hold opens the fan after about a quarter of a second, with no text selection and no menu of
      Chrome's own. If the wait feels long or short, say so: it is `HoldTime` in the theme.
- [ ] A quick flick toward Rectangle switches to it.
- [ ] Sliding back to Cancel and lifting changes nothing.
- [ ] The fan appears at once, with no flash or half-drawn frame.
- [ ] The hand does not hide the slot being chosen, and the card at the top can be read. Try both
      hands: the fan opens to the right.
- [ ] Pulling down the notification shade during a hold changes nothing.

## Files (stage 11)

- [ ] Save a new picture. Chrome downloads untitled.pxpaint.
- [ ] Open a file called anything else, change it and save. The download has that name. Android adds
      a number when the file exists, as "sketch (1).pxpaint".
- [ ] Export PNG on that file downloads its name with .png.

## Everywhere

- [ ] Turn the phone with a sheet open, with the command sheet open and the keyboard up, and with the
      picker open.
- [ ] Each screen against its mockup in paint/artifacts/mobile-shell-design/.

## Known, and not faults of the phone

- Back while the help picker is on leaves the page.
- Back does nothing once after a reload with something open.
