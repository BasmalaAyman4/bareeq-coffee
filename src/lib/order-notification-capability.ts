export function orderPushCapability({
  secure,
  pushApis,
  appleMobile,
  standalone,
  embedded,
}: {
  secure: boolean;
  pushApis: boolean;
  appleMobile: boolean;
  standalone: boolean;
  embedded: boolean;
}) {
  if (embedded) return 'open_browser';
  if (appleMobile && !standalone) return 'home_screen';
  return secure && pushApis ? 'background' : 'foreground';
}
