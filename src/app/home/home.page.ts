import { Component } from '@angular/core';
import { IonicModule } from '@ionic/angular';
import { CommonModule, NgIf, NgFor, DatePipe } from '@angular/common';

declare global { interface Window { plugins: any } }

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [IonicModule, CommonModule, NgIf, NgFor],
  templateUrl: './home.page.html',
  providers: [DatePipe],
})
export class HomePage {
  calls: any[] = [];
  loading = false;
  error = '';

  private get calllog() { return window.plugins?.calllog; }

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

  async readCalls() {
    this.loading = true; this.error = '';
    try {
      const ok = await this.ensurePermission();
      if (!ok) { this.error = 'Permission denied or plugin missing.'; return; }
      await new Promise<void>((resolve, reject) => {
        this.calllog.getCallLog(
          (res: any[]) => { this.calls = (res || []).slice(0, 50); resolve(); },
          (err: any) => reject(err),
          { limit: 200 }
        );
      });
    } catch (e: any) {
      this.error = String(e?.message || e);
    } finally {
      this.loading = false;
    }
  }
}
