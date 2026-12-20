#import <WebKit/WebKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

// Deliberately limited to the app bundle. Scheme tasks never open user or network files.
@interface GruntzStudioAssets : NSObject <WKURLSchemeHandler>
@end

@implementation GruntzStudioAssets
- (void)webView:(WKWebView *)view stopURLSchemeTask:(id<WKURLSchemeTask>)task {}
- (void)webView:(WKWebView *)view startURLSchemeTask:(id<WKURLSchemeTask>)task {
  NSURL *url = task.request.URL;
  NSString *path = url.path;
  if (![url.host isEqualToString:@"localhost"] || !path || [path containsString:@".."] ||
      [path containsString:@"\\"] || [path containsString:@"\0"] ||
      ![task.request.HTTPMethod isEqualToString:@"GET"]) {
    [task didFailWithError:[NSError errorWithDomain:NSURLErrorDomain code:NSURLErrorBadURL userInfo:nil]];
    return;
  }
  NSString *base = [NSBundle.mainBundle.resourcePath stringByAppendingPathComponent:@"GruntzStudio"];
  NSString *alt = [path stringByReplacingOccurrencesOfString:@"^/nutrition-app/recipes/[^/.]+"
    withString:@"/nutrition-app/recipes/_" options:NSRegularExpressionSearch range:NSMakeRange(0,path.length)];
  for (NSString *name in @[path, alt]) {
    for (NSString *suffix in @[@"", @"/index.html", @".html"]) {
      NSString *file = [base stringByAppendingPathComponent:[name stringByAppendingString:suffix]];
      NSData *data = [NSData dataWithContentsOfFile:file options:NSDataReadingMappedIfSafe error:nil];
      if (!data) continue;
      NSString *ext = file.pathExtension.lowercaseString;
      NSDictionary *types = @{@"js":@"application/javascript", @"mjs":@"application/javascript", @"wasm":@"application/wasm",
                              @"css":@"text/css", @"json":@"application/json", @"html":@"text/html", @"mp4":@"video/mp4"};
      NSString *mime = types[ext] ?: [UTType typeWithFilenameExtension:ext].preferredMIMEType ?: @"application/octet-stream";
      NSMutableDictionary *headers = [@{@"Content-Type":mime, @"Cache-Control":@"no-store"} mutableCopy];
      NSInteger status = 200;
      if ([ext isEqualToString:@"mp4"]) {
        headers[@"Accept-Ranges"] = @"bytes";
        NSString *range = [task.request valueForHTTPHeaderField:@"Range"];
        if ([range hasPrefix:@"bytes="] && data.length) {
          NSArray *pair = [[range substringFromIndex:6] componentsSeparatedByString:@"-"];
          NSUInteger start = [pair.firstObject integerValue];
          NSUInteger end = [pair.lastObject length] ? MIN((NSUInteger)[pair.lastObject integerValue],data.length-1) : data.length-1;
          if (pair.count == 2 && start <= end) {
            headers[@"Content-Range"] = [NSString stringWithFormat:@"bytes %lu-%lu/%lu",(unsigned long)start,(unsigned long)end,(unsigned long)data.length];
            data = [data subdataWithRange:NSMakeRange(start,end-start+1)];
            status = 206;
          }
        }
      }
      headers[@"Content-Length"] = @(data.length).stringValue;
      [task didReceiveResponse:[[NSHTTPURLResponse alloc] initWithURL:url statusCode:status HTTPVersion:@"HTTP/1.1" headerFields:headers]];
      [task didReceiveData:data];
      [task didFinish];
      return;
    }
  }
  [task didReceiveResponse:[[NSHTTPURLResponse alloc] initWithURL:url statusCode:404 HTTPVersion:@"HTTP/1.1" headerFields:@{}]];
  [task didFinish];
}
@end
