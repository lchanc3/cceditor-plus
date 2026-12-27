const SOURCE_URL = 'https://github.com/lchanc3/cceditor-plus';

/**
 * AGPL-3.0 section 13 requires that anyone interacting with this app over a
 * network be offered its source, so the link is a licence obligation, not
 * decoration. Keep it visible on every page.
 */
export function Footer() {
  return (
    <footer className="px-4 py-6 text-center text-xs text-dim">
      角色卡只在你的瀏覽器裡處理，不會上傳。CCEditor+ 採 AGPL-3.0 授權，
      <a
        href={SOURCE_URL}
        target="_blank"
        rel="noreferrer noopener"
        className="text-accent underline underline-offset-2"
      >
        原始碼
      </a>
      公開。
    </footer>
  );
}
