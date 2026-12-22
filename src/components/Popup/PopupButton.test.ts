import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { hidePopup, showPopup } from './Popup.tsx';
import { PopupButton } from './PopupViews.tsx';

describe('PopupButton', () => {
  it('runs the action once for a double-click', async () => {
    // A double-click on Download saved two copies, or zipped a batch twice.
    let runs = 0;
    let finish!: () => void;
    const onClick = () => {
      runs++;
      return new Promise<void>(r => { finish = r; });
    };
    showPopup(createElement(PopupButton, { onClick }, 'Download'));
    const btn = document.querySelector<HTMLButtonElement>('#popup button')!;
    btn.click();
    btn.click();
    expect(runs).toBe(1);
    finish();
    await Promise.resolve();
    await Promise.resolve();
    // Straight after it finishes is still the same double-click.
    btn.click();
    expect(runs).toBe(1);
    hidePopup();
  });
});
