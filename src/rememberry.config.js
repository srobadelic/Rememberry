/*
 * Rememberry server configuration
 * ===============================
 *
 * This file is read by every browser that opens the editor on this server.
 * Edit it on the server; nothing else needs to change. It is plain data:
 * Rememberry checks every value, ignores anything it does not recognize, and
 * applies colors only in #RRGGBB form, so a typo cannot break the page.
 *
 * appearance
 *   default          "system" (follow each person's computer setting),
 *                    "light" or "dark". Used by the editor until a person picks
 *                    their own, and by every exported Canvas activity.
 *   allowUserChoice  true shows the System / Light / Dark picker in the
 *                    editor header (each person's choice is kept in their own
 *                    browser). false hides it and always uses the default.
 *
 * customColors
 *   enabled          Use the colors below. Set false to use the neutral
 *                    fallback palette. Colors also apply to exported activities.
 *   colors           Named #RRGGBB colors. Omit a name to use its fallback.
 *
 *   Accessibility: the same colors are used in light and dark mode, so keep
 *   primary and primaryDark dark, and background and surface light. When
 *   custom colors are on, the editor checks the main text pairs and lists any
 *   that fall below WCAG AA (4.5:1) in the browser's developer console.
 *
 * The Archivo typeface and the berry logo are not affected by this file.
 */
window.REMEMBERRY_CONFIG = {
  appearance: {
    default: 'system',
    allowUserChoice: true
  },
  customColors: {
    enabled: true,
    colors: {
      primary: '#263F50',
      primaryDark: '#182630',
      accent: '#9ABDD2',
      accentLight: '#C1D8E6',
      secondary: '#92B6CA',
      success: '#23684E',
      neutralDark: '#53616B',
      neutralLight: '#CBD6DE',
      surface: '#EDF1F4',
      link: '#285674',
      background: '#FFFFFF'
    }
  },
  support: {
    // Public URL of your ticket portal or a support form hosted by your backend.
    // Use HTTPS or a root-relative path such as /support/new. Leave blank for help.
    // Keep ticketing API credentials on the backend.
    ticketUrl: ''
  }
};
