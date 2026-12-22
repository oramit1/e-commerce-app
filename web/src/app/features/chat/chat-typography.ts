/**
 * The app's templates use mat-font-* classes, but the theme does not emit them
 * (no mat.system-classes()), so they have no effect anywhere yet. The chat maps the ones it
 * uses to the M3 type tokens, scoped to its own components.
 */
export const CHAT_TYPOGRAPHY = `
  .mat-font-title-md { font: var(--mat-sys-title-medium); }
  .mat-font-title-sm { font: var(--mat-sys-title-small); }
  .mat-font-body-md { font: var(--mat-sys-body-medium); }
  .mat-font-body-sm { font: var(--mat-sys-body-small); }
  .mat-font-label-md { font: var(--mat-sys-label-medium); }
  .mat-font-label-sm { font: var(--mat-sys-label-small); }
`;
