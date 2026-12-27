// Next.js does not add the address of the client if the request already has X-Forwarded-For,
// so a client could send a false address. This adds the real one at the end, as each proxy does.
const http = require("node:http");

const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (event, req, ...rest) {
  if (event === "request" && req.socket.remoteAddress) {
    const before = req.headers["x-forwarded-for"];
    req.headers["x-forwarded-for"] = (before ? before + ", " : "") + req.socket.remoteAddress;
  }
  return emit.call(this, event, req, ...rest);
};
