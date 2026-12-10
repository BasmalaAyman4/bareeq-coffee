export function trackingRoute(pathname: string) {
  return pathname.match(
    /^(.*)\/track-order(?:\/([a-f0-9]{64})|\/index\.html)?\/?$/,
  );
}
