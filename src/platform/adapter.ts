/**
 * 平台适配层契约。核心逻辑与渲染只通过本接口访问宿主能力，
 * 后续接入微信（wx.*）/ 抖音（tt.*）时新增 wx.ts / tt.ts 实现即可。
 */

export type PlatformName = 'web' | 'wx' | 'tt';

export interface SharePayload {
  title: string;
  /** 例如 "level=1-2"，从分享卡片进入时可读取 */
  query?: string;
  imageUrl?: string;
}

export interface PlatformAdapter {
  readonly name: PlatformName;
  storageGet(key: string): string | null;
  storageSet(key: string, value: string): void;
  vibrateShort(): void;
  /** 分享（web 端可为空实现或复制链接） */
  share(payload: SharePayload): void;
  /** 启动参数（从分享卡片进入时携带的 query） */
  getLaunchQuery(): Record<string, string>;
  onShow(cb: () => void): void;
  onHide(cb: () => void): void;
  /** 逻辑画布尺寸与设备像素比（渲染器据此设置 canvas.width/height） */
  getViewport(): { width: number; height: number; dpr: number };
}
