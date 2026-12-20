package com.reactnativecommunity.webview;

import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.MimeTypeMap;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import java.io.ByteArrayInputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/** Serve only signed app resources. No HTTP listener, file: access or remote fallback. */
final class GruntzAssets {
    private static final String HOST = "appassets.androidplatform.net";

    static WebResourceResponse load(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        if (!"https".equals(url.getScheme()) || !HOST.equals(url.getAuthority())) return null;
        String path = url.getPath();
        if (path == null || path.contains("..") || path.contains("\\") || path.indexOf(0) >= 0 ||
                !"GET".equals(request.getMethod())) return missing();
        AssetManager assets = view.getContext().getAssets();
        path = path.replaceAll("/+$", "");
        String alt = path.replaceFirst("^/nutrition-app/recipes/[^/.]+", "/nutrition-app/recipes/_");
        for (String name : new String[]{path, path + "/index.html", path + ".html", alt, alt + "/index.html", alt + ".html"}) {
            if (name.isEmpty()) continue;
            try {
                InputStream stream = assets.open("GruntzStudio" + name, AssetManager.ACCESS_RANDOM);
                String ext = name.substring(name.lastIndexOf('.') + 1);
                String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                if (ext.equals("js") || ext.equals("mjs")) type = "application/javascript";
                if (ext.equals("wasm")) type = "application/wasm";
                if (ext.equals("json")) type = "application/json";
                if (type == null) type = "application/octet-stream";
                Map<String,String> headers = new HashMap<>();
                headers.put("Cache-Control", "no-store");
                headers.put("X-Content-Type-Options", "nosniff");
                int length = stream.available();
                int status = 200;
                if (ext.equals("mp4")) {
                    headers.put("Accept-Ranges", "bytes");
                    String range = request.getRequestHeaders().get("Range");
                    if (range != null && range.matches("bytes=[0-9]{1,9}-[0-9]{0,9}")) {
                        int dash = range.indexOf('-');
                        int start = Integer.parseInt(range.substring(6, dash));
                        int end = dash == range.length() - 1 ? length - 1
                                : Math.min(length - 1, Integer.parseInt(range.substring(dash + 1)));
                        if (start > end) { stream.close(); return missing(); }
                        // Android WebView seeks to the requested offset itself. Skipping here
                        // as well corrupts every request that starts beyond the first byte.
                        // It reads to EOF even for a bounded range, so cap only the tail.
                        if (end < length - 1) {
                            byte[] prefix = new byte[end + 1];
                            try (DataInputStream input = new DataInputStream(stream)) {
                                input.readFully(prefix);
                            }
                            stream = new ByteArrayInputStream(prefix);
                        }
                        headers.put("Content-Range", "bytes " + start + "-" + end + "/" + length);
                        status = 206;
                        length = end - start + 1;
                    }
                }
                headers.put("Content-Length", Integer.toString(length));
                return new WebResourceResponse(type, type.startsWith("text/") ? "UTF-8" : null,
                        status, status == 206 ? "Partial Content" : "OK", headers, stream);
            } catch (IOException absent) { /* Try the static export's index and recipe routes. */ }
        }
        return missing();
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain","UTF-8",404,"Not Found",null,new ByteArrayInputStream(new byte[0]));
    }
}
