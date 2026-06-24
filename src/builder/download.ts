import https from 'node:https';
import http from 'node:http';

// ============================================================================
// HTTP Fetch Helpers (using built-in https, no external dependencies)
// ============================================================================

function fetchUrl(url: string, maxRedirects: number = 5): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https') ? https : http;
    const req = client.get(url, { headers: { 'User-Agent': 'CNPCJavadocCacheBuilder/1.0' } }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        if (maxRedirects <= 0) {
          res.resume();
          reject(new Error(`Too many redirects fetching ${url}`));
          return;
        }
        // Resolve relative redirect URLs
        let redirectUrl: string;
        try {
          redirectUrl = new URL(res.headers.location, url).toString();
        } catch {
          res.resume();
          reject(new Error(`Invalid redirect URL: ${res.headers.location}`));
          return;
        }
        // Validate protocol
        if (!redirectUrl.startsWith('http://') && !redirectUrl.startsWith('https://')) {
          res.resume();
          reject(new Error(`Unsupported redirect protocol: ${redirectUrl}`));
          return;
        }
        // Reject private/internal IP ranges
        let hostname: string;
        try {
          hostname = new URL(redirectUrl).hostname;
        } catch {
          res.resume();
          reject(new Error(`Invalid redirect URL (hostname parse failed): ${redirectUrl}`));
          return;
        }
        if (
          hostname === 'localhost' ||
          hostname === '0.0.0.0' ||
          hostname.startsWith('127.') ||
          hostname.startsWith('10.') ||
          /^172\.(1[6-9]|2\d|3[01])\./.test(hostname) ||
          hostname.startsWith('192.168.') ||
          hostname.startsWith('169.254.')
        ) {
          res.resume();
          reject(new Error(`Redirect to private/internal address blocked: ${hostname}`));
          return;
        }
        res.resume();
        fetchUrl(redirectUrl, maxRedirects - 1).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP error ${res.statusCode} fetching ${url}`));
        return;
      }
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(120_000, () => { req.destroy(); reject(new Error('Timeout')); });
  });
}

async function fetchBytes(url: string): Promise<Buffer> {
  console.error(`  Downloading: ${url}`);
  const maxRetries = 3;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fetchUrl(url);
    } catch (err) {
      if (attempt < maxRetries) {
        console.error(`  Retry ${attempt}/${maxRetries}...`);
        await new Promise(r => setTimeout(r, 2000 * attempt));
      } else {
        throw err;
      }
    }
  }
  throw new Error('Unreachable'); // TS control-flow: always exits via loop above
}

export async function fetchText(url: string): Promise<string> {
  const bytes = await fetchBytes(url);
  return bytes.toString('utf-8');
}
