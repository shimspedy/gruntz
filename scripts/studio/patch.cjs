// Narrow hooks for local assets only. Preserve the WebView library's navigation,
// bridge and OS handling. Check anchors on every install so upgrades fail loudly.
const fs = require('node:fs');
const path = require('node:path');
const lib = path.dirname(require.resolve('react-native-webview/package.json'));
const android = path.join(lib,'android/src/main/java/com/reactnativecommunity/webview');
const apple = path.join(lib, 'apple');
function insert(file, anchor, code) {
  const contents = fs.readFileSync(file, 'utf8');
  if (contents.includes(code)) return;
  if (contents.split(anchor).length !== 2) throw new Error('Check WebView asset loader in ' + file);
  fs.writeFileSync(file, contents.replace(anchor, anchor + code));
}
fs.copyFileSync(path.join(__dirname,'GruntzAssets.h'), path.join(apple,'GruntzAssets.h'));
fs.copyFileSync(path.join(__dirname,'GruntzAssets.java'), path.join(android,'GruntzAssets.java'));
insert(path.join(android,'RNCWebViewClient.java'), 'public class RNCWebViewClient extends WebViewClient {', `
  @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
    WebResourceResponse local = GruntzAssets.load(view, request);
    return local != null ? local : super.shouldInterceptRequest(view, request);
  }
`);
const ios = path.join(apple,'RNCWebViewImpl.m');
insert(ios, '#import "RNCWebViewImpl.h"', '\n#import "GruntzAssets.h"');
insert(ios, 'WKWebViewConfiguration *wkWebViewConfig = [WKWebViewConfiguration new];',
  '\n  [wkWebViewConfig setURLSchemeHandler:[GruntzStudioAssets new] forURLScheme:@"gruntzstudio"];');
// AndroidX reports an origin, whereas WebKit reports the frame document URL.
// Resolve the verified local main frame before the native allow-list checks its path.
insert(path.join(android,'RNCWebView.java'),
  '@NonNull JavaScriptReplyProxy replyProxy) {', `
                if ("https".equals(sourceOrigin.getScheme()) && "appassets.androidplatform.net".equals(sourceOrigin.getAuthority())) {
                    if (isMainFrame && view.getUrl() != null) RNCWebView.this.onMessage(message.getData(), view.getUrl());
                    return;
                }`);
