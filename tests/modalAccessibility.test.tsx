import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Modal, restoreModalTriggerFocus } from '../src/components/ui/Modal';

const ROOT_DIR = path.resolve(__dirname, '..');

describe('Modal Radix Dialog accessibility migration', () => {
  it('uses @radix-ui/react-dialog primitives and removes manual body overflow and hardcoded modal-title ID', () => {
    const modalSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/ui/Modal.tsx'), 'utf8');

    expect(modalSrc).toContain("from '@radix-ui/react-dialog'");
    expect(modalSrc).toContain('<Dialog.Root');
    expect(modalSrc).toContain('<Dialog.Portal>');
    expect(modalSrc).toContain('<Dialog.Overlay');
    expect(modalSrc).toContain('<Dialog.Content');
    expect(modalSrc).toContain('<Dialog.Title');
    expect(modalSrc).toContain('<Dialog.Description');
    expect(modalSrc).toContain('<Dialog.Close asChild>');

    // No hardcoded modal-title ID
    expect(modalSrc).not.toContain('id="modal-title"');
    expect(modalSrc).not.toContain('aria-labelledby="modal-title"');

    // No manual body overflow locking or manual Escape document listener
    expect(modalSrc).not.toContain('document.body.style.overflow');
    expect(modalSrc).not.toContain("document.addEventListener('keydown'");

    // Explicitly passes aria-describedby={undefined} when description is omitted to prevent Radix warnings
    expect(modalSrc).toContain("'aria-describedby': undefined");

    // Wires focus restoration and Escape/outside dismissal guards through Radix callbacks
    expect(modalSrc).toContain('onCloseAutoFocus');
    expect(modalSrc).toContain('onEscapeKeyDown');
    expect(modalSrc).toContain('onPointerDownOutside');
    expect(modalSrc).toContain('onOpenChange');
  });

  it('renders role="dialog" with unique Radix-generated title IDs and never uses hardcoded modal-title', () => {
    const html = renderToStaticMarkup(
      <>
        <Modal isOpen={true} onClose={vi.fn()} title="First Dialog">
          <p>First body</p>
        </Modal>
        <Modal isOpen={true} onClose={vi.fn()} title="Second Dialog">
          <p>Second body</p>
        </Modal>
      </>
    );

    expect(html).toContain('role="dialog"');
    expect(html).not.toContain('modal-title');

    const titleIds = Array.from(html.matchAll(/<h2[^>]+id="([^"]+)"/g)).map((m) => m[1]);
    expect(titleIds).toHaveLength(2);
    expect(titleIds[0]).toBeTruthy();
    expect(titleIds[1]).toBeTruthy();
    expect(titleIds[0]).not.toBe(titleIds[1]);
  });

  it('renders Dialog.Description only when description is provided', () => {
    const withDescHtml = renderToStaticMarkup(
      <Modal
        isOpen={true}
        onClose={vi.fn()}
        title="Confirm Import"
        description="Found 12 words in the CSV file."
      >
        <p>Body</p>
      </Modal>
    );
    expect(withDescHtml).toContain('Found 12 words in the CSV file.');
    expect(withDescHtml).toMatch(/<p[^>]+id="[^"]+"[^>]*>Found 12 words in the CSV file\.<\/p>/);

    const withoutDescHtml = renderToStaticMarkup(
      <Modal isOpen={true} onClose={vi.fn()} title="Add Word">
        <p>Body</p>
      </Modal>
    );
    expect(withoutDescHtml).not.toContain('aria-describedby=');
    expect(withoutDescHtml).not.toMatch(/<p[^>]+id="radix-/);
  });

  it('renders explicit type="button" and aria-label="Close modal" on close button and respects hideCloseButton', () => {
    const openHtml = renderToStaticMarkup(
      <Modal isOpen={true} onClose={vi.fn()} title="Edit Word">
        <button type="submit">Save</button>
      </Modal>
    );
    expect(openHtml).toMatch(/<button[^>]*type="button"[^>]*aria-label="Close modal"/);

    const hiddenCloseHtml = renderToStaticMarkup(
      <Modal isOpen={true} onClose={vi.fn()} title="Leave session?" hideCloseButton={true}>
        <button type="button">Stay</button>
      </Modal>
    );
    expect(hiddenCloseHtml).not.toContain('aria-label="Close modal"');
  });

  it('renders nothing when isOpen is false', () => {
    const closedHtml = renderToStaticMarkup(
      <Modal isOpen={false} onClose={vi.fn()} title="Hidden Dialog">
        <p>Should not render</p>
      </Modal>
    );
    expect(closedHtml).toBe('');
  });

  it('preserves responsive mobile bottom-sheet, desktop centered dialog, and safe-area styling', () => {
    const html = renderToStaticMarkup(
      <Modal isOpen={true} onClose={vi.fn()} title="Add Word">
        <p>Content</p>
      </Modal>
    );
    expect(html).toContain('items-end sm:items-center');
    expect(html).toContain('rounded-t-2xl sm:rounded-2xl');
    expect(html).toContain('max-h-[88dvh] sm:max-h-[90vh]');
    expect(html).toContain('safe-area-inset-bottom');
    expect(html).toContain('data-testid="modal-backdrop"');
    expect(html).toContain('data-testid="modal-drag-header"');
    expect(html).toContain('data-testid="modal-drag-handle"');
  });

  it('restores focus to connected trigger elements and skips disconnected (deleted) triggers safely', () => {
    const connectedFocus = vi.fn();
    expect(
      restoreModalTriggerFocus({ isConnected: true, focus: connectedFocus })
    ).toBe(true);
    expect(connectedFocus).toHaveBeenCalledTimes(1);

    const deletedRowFocus = vi.fn();
    expect(
      restoreModalTriggerFocus({ isConnected: false, focus: deletedRowFocus })
    ).toBe(false);
    expect(deletedRowFocus).not.toHaveBeenCalled();

    expect(restoreModalTriggerFocus(null)).toBe(false);
    expect(restoreModalTriggerFocus(undefined)).toBe(false);
  });
});
