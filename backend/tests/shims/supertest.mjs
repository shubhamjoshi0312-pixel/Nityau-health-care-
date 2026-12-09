import http from 'node:http';
import zlib from 'node:zlib';

class TestRequest {
  constructor(app, method, path) {
    this.app = app;
    this.method = method.toUpperCase();
    this.path = path;
    this.headers = {};
    this.payload = undefined;
  }

  set(key, value) {
    this.headers[key.toLowerCase()] = value;
    return this;
  }

  send(body) {
    this.payload = body;
    return this;
  }

  then(resolve, reject) {
    return this._execute().then(resolve, reject);
  }

  async _execute() {
    const server = http.createServer(this.app);
    await new Promise((res) => server.listen(0, '127.0.0.1', res));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    try {
      const bodyStr =
        this.payload !== undefined ? JSON.stringify(this.payload) : undefined;
      const reqHeaders = { ...this.headers };
      if (bodyStr !== undefined) {
        reqHeaders['content-type'] = reqHeaders['content-type'] || 'application/json';
        reqHeaders['content-length'] = Buffer.byteLength(bodyStr);
      }

      const response = await new Promise((resolve, reject) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port,
            path: this.path,
            method: this.method,
            headers: reqHeaders,
          },
          (res) => {
            const chunks = [];
            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () => {
              const rawBuffer = Buffer.concat(chunks);
              const decodedBuffer =
                res.headers['content-encoding'] === 'gzip'
                  ? zlib.gunzipSync(rawBuffer)
                  : rawBuffer;
              const text = decodedBuffer.toString('utf8');
              let parsedBody = {};
              try {
                parsedBody = text ? JSON.parse(text) : {};
              } catch {
                parsedBody = text;
              }
              resolve({
                status: res.statusCode,
                statusCode: res.statusCode,
                headers: res.headers,
                text,
                body: parsedBody,
              });
            });
          }
        );
        req.on('error', reject);
        if (bodyStr !== undefined) {
          req.write(bodyStr);
        }
        req.end();
      });

      return response;
    } finally {
      await new Promise((res) => server.close(res));
    }
  }
}

export default function request(app) {
  return {
    get: (path) => new TestRequest(app, 'GET', path),
    post: (path) => new TestRequest(app, 'POST', path),
    patch: (path) => new TestRequest(app, 'PATCH', path),
    put: (path) => new TestRequest(app, 'PUT', path),
    delete: (path) => new TestRequest(app, 'DELETE', path),
  };
}
