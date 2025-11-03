import { Component, OnDestroy } from '@angular/core';
import { IonicModule, Platform } from '@ionic/angular';
import { CommonModule, NgIf, NgFor, DatePipe } from '@angular/common';

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [IonicModule, CommonModule, NgIf, NgFor],
  templateUrl: './home.page.html',
  providers: [DatePipe],
})
export class HomePage implements OnDestroy {
  // UI state
  calls: any[] = [];
  loading = false;
  error = '';

  // Error log shown on the page
  errLog: string[] = [];

  // Background status
  bgRunning = false;
  lastSyncAt: number | null = null;
  private pollHandle: any = null;
  private readonly POLL_MS = 30_000; // poll every 30s

  // --- Access Cordova globals safely (no TS errors) ---
  private get calllog(): any {
    return (window as any)?.plugins?.calllog;
  }
  private get bgMode(): any {
    return (window as any)?.cordova?.plugins?.backgroundMode;
  }

  constructor(private plt: Platform) {
    this.plt.ready().then(async () => {
      try {
        const ok = await this.ensurePermission();
        if (!ok) {
          this.setError('Permission denied or plugin missing.');
          return;
        }
        await this.sendLast50OnLoad();
        // Auto-start background sync if you want:
        // await this.startBackground();
      } catch (e: any) {
        this.setError('Init error: ' + (e?.message ?? String(e)));
      }
    });
  }

  ngOnDestroy() {
    this.stopBackground();
  }

  // ========= UI actions =========

  async readCalls() {
    this.loading = true; this.error = '';
    try {
      const ok = await this.ensurePermission();
      if (!ok) { this.setError('Permission denied or plugin missing.'); return; }

      const list = await this.getRawCallLog(200);
      this.calls = (list || []).slice(0, 50);
    } catch (e: any) {
      this.setError('readCalls: ' + (e?.message ?? String(e)));
    } finally {
      this.loading = false;
    }
  }

  async startBackground() {
    try {
      const ok = await this.ensurePermission();
      if (!ok) { this.setError('Permission denied or plugin missing.'); return; }

      try {
        this.bgMode?.enable?.();
        this.bgMode?.setDefaults?.({ silent: true });
        this.bgMode?.on?.('activate', () => {
          this.bgMode?.disableWebViewOptimizations?.();
        });
      } catch (e: any) {
        this.addErr('background mode enable error: ' + (e?.message ?? String(e)));
      }

      await this.pollOnce(); // first run immediately
      this.pollHandle = setInterval(
        () => this.pollOnce().catch(err => this.addErr('pollOnce: ' + err)),
        this.POLL_MS
      );
      this.bgRunning = true;
    } catch (e: any) {
      this.setError('startBackground: ' + (e?.message ?? String(e)));
    }
  }

  stopBackground() {
    if (this.pollHandle) {
      clearInterval(this.pollHandle);
      this.pollHandle = null;
    }
    try { this.bgMode?.disable?.(); } catch {}
    this.bgRunning = false;
  }

  // ========= Core logic =========

  /** Ask for runtime permission (Android) */
  private ensurePermission(): Promise<boolean> {
    return new Promise((resolve) => {
      const cl = this.calllog;
      if (!cl) return resolve(false);
      cl.hasReadPermission(
        () => resolve(true),
        () => cl.requestReadPermission(
          () => resolve(true),
          () => resolve(false)
        )
      );
    });
  }

  /** Get raw call log from plugin (limit) */
  private getRawCallLog(limit: number): Promise<any[]> {
    return new Promise((resolve, reject) => {
      const cl = this.calllog;
      if (!cl) return reject('calllog plugin missing');
      cl.getCallLog(
        (res: any[]) => resolve(res || []),
        (err: any) => reject(err),
        { limit }
      );
    });
  }

  /** Last-sent timestamp (ms) persisted in localStorage */
  private get lastSent(): number {
    return Number(localStorage.getItem('lastSentTs') || '0');
  }
  private set lastSent(v: number) {
    localStorage.setItem('lastSentTs', String(v));
  }

  /** On app load: show & send last 50 entries */
  private async sendLast50OnLoad() {
    const list = await this.getRawCallLog(200);
    const last50 = (list || []).slice(0, 50);
    this.calls = last50;
    await this.sendEntries(last50);
    this.markSynced(last50);
  }

  /** Polling step: send items newer than lastSent */
  private async pollOnce() {
    const since = this.lastSent || 0;
    const list = await this.getRawCallLog(200);

    const normalizeDate = (x: any) => Number((x?.date ?? 0).toString());
    const fresh = (list || []).filter(e => normalizeDate(e) > since);

    fresh.sort((a, b) => normalizeDate(a) - normalizeDate(b));

    if (fresh.length) {
      await this.sendEntries(fresh);
      this.markSynced(fresh);
    }
  }

  /** POST entries to your API */
  private async sendEntries(entries: any[]) {
    try {
      const payload = {
        entries: entries.map(e => ({
          number: e.number ?? null,
          name: e.name ?? null,
          type: e.type ?? null,
          duration: Number(e.duration ?? 0),
          date: Number(e.date ?? 0),
        })),
      };

      const res = await fetch('https://drdesk.live/api/datafromphone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status}: ${text || res.statusText}`);
      }

      this.lastSyncAt = Date.now();
    } catch (e: any) {
      this.addErr('sendEntries: ' + (e?.message ?? String(e)));
      throw e;
    }
  }

  /** Update lastSent using the max date we just sent */
  private markSynced(sent: any[]) {
    const maxTs = sent.reduce(
      (m, e) => Math.max(m, Number(e?.date || 0)),
      this.lastSent
    );
    if (maxTs) this.lastSent = maxTs;
  }

  // ========= Error helpers (also shown in UI) =========

  private setError(msg: string) {
    this.error = msg;
    this.addErr(msg);
  }

  private addErr(msg: string) {
    const stamped = `[${new Date().toLocaleString()}] ${msg}`;
    this.errLog.unshift(stamped);
    if (this.errLog.length > 200) this.errLog.length = 200;
  }
}
