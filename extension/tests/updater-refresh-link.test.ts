import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

class FakeDomElement {
  tagName: string;
  id = '';
  type = '';
  href = '';
  target = '';
  download = '';
  rel = '';
  textContent = '';
  style: { cssText: string } = { cssText: '' };
  onclick: ((e?: unknown) => void) | null = null;
  children: FakeDomElement[] = [];
  parentNode: FakeDomElement | null = null;
  private listeners: Record<string, Array<(e?: unknown) => void>> = {};

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
  }

  appendChild(child: FakeDomElement): FakeDomElement {
    if (child.parentNode) {
      child.remove();
    }
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  remove() {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    this.parentNode = null;
  }

  addEventListener(event: string, cb: (e?: unknown) => void) {
    if (!this.listeners[event]) this.listeners[event] = [];
    this.listeners[event].push(cb);
  }

  findAll(predicate: (el: FakeDomElement) => boolean): FakeDomElement[] {
    const matches: FakeDomElement[] = [];
    const visit = (node: FakeDomElement) => {
      for (const child of node.children) {
        if (predicate(child)) matches.push(child);
        visit(child);
      }
    };
    visit(this);
    return matches;
  }

  findById(id: string): FakeDomElement | null {
    return this.findAll((el) => el.id === id)[0] || null;
  }
}

function loadUpdaterHarness(options: { href: string; pathname?: string; userAgent?: string }) {
  const updaterPath = path.resolve(import.meta.dirname, '..', 'toolkit-src', 'sync', 'updater.js');
  const updaterSrc = fs.readFileSync(updaterPath, 'utf8');

  const body = new FakeDomElement('body');
  const sandbox: Record<string, unknown> = {
    SCRIPT_VERSION: 'v0.1.8',
    PUBLIC_HOMEPAGE_URL: 'https://study-tool-amaes.pages.dev',
    COMMUNITY_RELAY_URL: 'https://amaes-community-relay.example',
    ICONS: { download: '' },
    window: {
      location: {
        href: options.href,
        pathname: options.pathname || '/2612/mod/quiz/attempt.php',
      },
    },
    navigator: {
      userAgent: options.userAgent || 'Mozilla/5.0 Chrome/131.0.0.0',
      clipboard: { writeText: async () => {} },
    },
    document: {
      body,
      getElementById: (id: string) => body.findById(id),
      createElement: (tag: string) => new FakeDomElement(tag),
      addEventListener: () => {},
      removeEventListener: () => {},
    },
    localStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
    sessionStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
    setTimeout,
    clearTimeout,
  };

  vm.runInNewContext(updaterSrc, sandbox);
  return {
    body,
    showExtensionUpdateModal: sandbox.showExtensionUpdateModal as (
      targetVersion: string,
      isReinstall?: boolean,
    ) => void,
  };
}

describe('showExtensionUpdateModal Refresh This Page control', () => {
  it('renders Refresh This Page as a native same-tab anchor link with hash stripped and no onclick dependency', () => {
    const { body, showExtensionUpdateModal } = loadUpdaterHarness({
      href: 'https://semestral.amaes.com/2612/mod/quiz/attempt.php?attempt=278914&cmid=5902#q3',
      pathname: '/2612/mod/quiz/attempt.php',
    });

    showExtensionUpdateModal('0.1.9', false);

    const modal = body.findById('amaes-update-guide-modal');
    expect(modal).not.toBeNull();

    const refreshControls = modal!.findAll((el) => el.textContent === 'Refresh This Page');
    expect(refreshControls).toHaveLength(1);

    const refreshLink = refreshControls[0];
    expect(refreshLink.tagName).toBe('A');
    expect(refreshLink.href).toBe(
      'https://semestral.amaes.com/2612/mod/quiz/attempt.php?attempt=278914&cmid=5902',
    );
    expect(refreshLink.target).not.toBe('_blank');
    expect(refreshLink.target).toBe('');
    expect(refreshLink.onclick).toBeNull();
  });

  it('preserves full query string when window.location.href has no hash', () => {
    const cleanUrl = 'https://semestral.amaes.com/2612/course/view.php?id=42';
    const { body, showExtensionUpdateModal } = loadUpdaterHarness({
      href: cleanUrl,
      pathname: '/2612/course/view.php',
      userAgent: 'Mozilla/5.0 Firefox/132.0',
    });

    showExtensionUpdateModal('0.1.8', true);

    const modal = body.findById('amaes-update-guide-modal');
    expect(modal).not.toBeNull();

    const refreshLink = modal!.findAll((el) => el.textContent === 'Refresh This Page')[0];
    expect(refreshLink).toBeDefined();
    expect(refreshLink.tagName).toBe('A');
    expect(refreshLink.href).toBe(cleanUrl);
    expect(refreshLink.target).not.toBe('_blank');
    expect(refreshLink.onclick).toBeNull();
  });
});
