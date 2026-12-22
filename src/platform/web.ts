/**
 * Web 平台适配器（Agent B）。
 * 实现 PlatformAdapter：localStorage 存档、短震动、Web Share、启动参数、前后台事件、视口信息。
 * 所有宿主 API 调用都用 try/catch 包裹，失败时静默降级。
 */
import { VIEW_H, VIEW_W } from '../core/constants';
import type { PlatformAdapter, SharePayload } from './adapter';

export function createWebAdapter(): PlatformAdapter {
  return {
    name: 'web',

    storageGet(key: string): string | null {
      try {
        return window.localStorage.getItem(key);
      } catch {
        // 隐私模式 / 存储被禁用
        return null;
      }
    },

    storageSet(key: string, value: string): void {
      try {
        window.localStorage.setItem(key, value);
      } catch {
        // 配额已满 / 存储被禁用：静默忽略
      }
    },

    vibrateShort(): void {
      try {
        navigator.vibrate?.(10);
      } catch {
        // 不支持震动：忽略
      }
    },

    share(payload: SharePayload): void {
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
          // 用户取消分享会 reject，静默忽略
          const p = navigator.share({ title: payload.title });
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
        // 不支持 Web Share 时忽略（MVP 不做复制链接等替代方案）
      } catch {
        // 忽略
      }
    },

    getLaunchQuery(): Record<string, string> {
      const out: Record<string, string> = {};
      try {
        const params = new URLSearchParams(location.search);
        params.forEach((value, key) => {
          out[key] = value;
        });
      } catch {
        // 忽略解析失败
      }
      return out;
    },

    onShow(cb: () => void): void {
      if (typeof document === 'undefined') return;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') cb();
      });
    },

    onHide(cb: () => void): void {
      if (typeof document === 'undefined') return;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') cb();
      });
    },

    getViewport(): { width: number; height: number; dpr: number } {
      const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      return {
        width: VIEW_W,
        height: VIEW_H,
        dpr: Math.min(rawDpr, 3),
      };
    },
  };
}
