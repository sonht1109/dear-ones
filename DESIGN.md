---
name: Dear Ones
description: A calm check-in calendar for a vault that delivers itself.
colors:
  leaf-green: "#0F6B43"
  leaf-green-deep: "#0C5937"
  binding-green: "#0B3D29"
  heart-yellow: "#F5B82E"
  heart-yellow-ink: "#734B00"
  alarm-red: "#BC2F28"
  wall: "#F1F5F0"
  page: "#FFFFFF"
  page-shade: "#E8EFE6"
  rule: "#CFDACC"
  ink: "#12211A"
  ink-soft: "#42534A"
  ink-faint: "#586960"
typography:
  numeral:
    fontFamily: "Be Vietnam Pro, system-ui, sans-serif"
    fontSize: "7rem"
    fontWeight: 800
    lineHeight: 0.95
    letterSpacing: "-0.04em"
  headline:
    fontFamily: "Be Vietnam Pro, system-ui, sans-serif"
    fontSize: "2.125rem"
    fontWeight: 700
    lineHeight: 1.2
  title:
    fontFamily: "Be Vietnam Pro, system-ui, sans-serif"
    fontSize: "1.1875rem"
    fontWeight: 700
    lineHeight: 1.5
  body:
    fontFamily: "Be Vietnam Pro, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "Be Vietnam Pro, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
rounded:
  sm: "0.375rem"
  md: "0.5rem"
  lg: "0.625rem"
components:
  button-primary:
    backgroundColor: "{colors.leaf-green}"
    textColor: "{colors.page}"
    rounded: "{rounded.md}"
    height: "2.5rem"
  button-primary-hover:
    backgroundColor: "{colors.leaf-green-deep}"
  input:
    backgroundColor: "{colors.page}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    height: "2.75rem"
---

# Design System: Dear Ones

## Overview

**Creative North Star: "The tear-off calendar"**

A block calendar hangs on the family wall. One look tells you the day, and you tear off a page. The check-in works the same way: one large number shows the time that is left, and the page falls away when you check in.

The calendar gives the app its colors, its numerals and one movement. It does not change the navigation or the controls. They stay standard.

**Key Characteristics:**
- Deep green sidebar, pale green wall, white pages
- One large numeral on the dashboard, and nowhere else
- Yellow for the heart in the logo and for "soon"
- Red only for a real alarm

## Colors

The values for both themes are in `web/src/app/globals.css`. The hex values here are for the light theme.

### Primary
- **Leaf Green** (#0F6B43): the main action, links, the calm calendar page.
- **Binding Green** (#0B3D29): the sidebar.

### Secondary
- **Heart Yellow** (#F5B82E): the heart in the logo, a check-in that is due in less than 24 hours, text selection. Use Heart Yellow Ink (#734B00) for text.

### Tertiary
- **Alarm Red** (#BC2F28): overdue, triggered, delivered, errors, and actions that delete or revoke.

### Neutral
- **Wall** (#F1F5F0), **Page** (#FFFFFF), **Page Shade** (#E8EFE6), **Rule** (#CFDACC): surfaces and borders.
- **Ink** (#12211A), **Ink Soft** (#42534A), **Ink Faint** (#586960): text. Each has a contrast of 4.5:1 or more on all neutral surfaces.

### Named Rules
**The Real Alarm Rule.** Red is only for a problem that needs an action now. A setup step that is still open is not red.

**The Admin Accent Rule.** An admin can set the accent color. `web/src/lib/branding.ts` makes the primary and sidebar colors from it, and changes the lightness until the text is readable.

## Typography

**Font:** Be Vietnam Pro for all text. It is made for Vietnamese accents. The build includes the font files, so the browser does not contact another server.

### Hierarchy
- **Numeral** (800, 7rem): the calendar page only.
- **Headline** (700, 2.125rem, 1.6875rem on phones): one for each page.
- **Title** (700, 1.1875rem): sections.
- **Body** (400, 1.0625rem): messages, up to 65 characters in a line.
- **Label** (600, 0.9375rem): buttons, rows, fields. Do not use text smaller than 0.8125rem.

## Layout

The sidebar is 15rem wide. The content is up to 64rem wide. Below 768px a bottom bar replaces the sidebar. The space between sections is 3rem, and rows in a list are 0.75rem to 0.875rem high in padding. On a phone, the check-in button must be visible without a scroll.

## Elevation & Depth

Surfaces are flat, with a 1px border. Only dialogs, menus, toasts and the calendar page that falls away have a shadow. The calendar shows depth with two page edges below it.

## Shapes

Corners are 0.625rem on surfaces and 0.5rem on controls. Dotted holes separate the calendar header from the page.

## Components

### Calendar page
`web/src/components/calendar-leaf.tsx`. The header color shows the state: calm (green), soon (yellow), alarm (red), quiet (grey green). A torn page falls in 600ms. With reduced motion it does not show.

### Buttons
`web/src/components/ui/button.tsx`. Primary is solid green. Outline is for a second action. Destructive is a red tint that becomes solid on hover. The large size is for the one main action on a page.

### Lists
One bordered surface with dividers (`listClass` in `web/src/components/ui/page.tsx`). Do not put each row in its own card. The actions of a row are always visible, and an icon button has an `aria-label`.

### Page parts
`web/src/components/ui/page.tsx` has the page title, the section heading, the label and value list, and the empty state. Section headings have no icons.

### Fields
`web/src/components/ui/input.tsx`. Use `Input`, `PasswordInput`, `NumberInput`, `Select` and `Textarea`. They show the label, the help text and the error, and connect them to the field for screen readers. Use `info` for a longer explanation. It shows in a tooltip next to the label.

### Notices, badges and avatars
`web/src/components/ui/notice.tsx` is for a message that the reader must see before the next step. `web/src/components/ui/badge.tsx` is for a short state. `web/src/components/ui/avatar.tsx` shows a photo or the first letter of the name.

### Pages without the sidebar
`web/src/components/public-frame.tsx` is for sign-in, onboarding and recipient pages. A Binding Green band with a dotted edge is at the top. The page has one column.

### Delivered vault
`web/src/components/delivered-vault.tsx`. The message from the owner comes first, then the save panel, then the entries. The owner's preview uses the same view. A print always uses the light colors.

### Emails
`api/internal/services/email_layout.go`. The band at the top shows the state: calm (green), soon (yellow), alarm (red). The button is always Leaf Green. Use hex values and system fonts, because an email cannot use the tokens or our font files.

### Navigation
White text on Binding Green. The active item has a white tint and a heavier weight.

## Do's and Don'ts

### Do:
- **Do** use the color tokens. They work in both themes and with a custom accent.
- **Do** test each page in Vietnamese, in dark mode and at 390px.
- **Do** say in the text what the color says.

### Don't:
- **Don't** use raw Tailwind colors such as `amber-50` or `bg-white` for new work.
- **Don't** use the large numeral for other numbers.
- **Don't** load fonts or images from another server.
