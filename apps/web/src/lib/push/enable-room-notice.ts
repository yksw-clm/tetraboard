import { settings } from "#lib/settings/settings.svelte.ts";

export async function enableRoomNotice(): Promise<NotificationPermission | undefined> {
  try {
    // iOS ではクリックの処理から直接許可を聞く必要がある。
    const permission =
      Notification.permission === "denied" ? "denied" : await Notification.requestPermission();
    if (permission !== "granted") return permission;
    const { ensureRegistration } = await import("./client.ts");
    await ensureRegistration();
    settings.setRoomNotice(true);
    return permission;
  } catch {
    // 登録できなければ設定をオンにしない。
  }
}
