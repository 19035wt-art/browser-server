function readStreamPrefix(stream, maxBytes = 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;

    const cleanup = () => {
      stream.removeListener("data", onData);
      stream.removeListener("end", onEnd);
      stream.removeListener("error", onError);
    };
    const finish = ended => {
      if (settled) return;
      settled = true;
      cleanup();
      if (!ended) stream.pause();
      resolve({
        prefix: Buffer.concat(chunks, size),
        ended: ended || (stream.readableEnded && stream.readableLength === 0)
      });
    };
    const onData = chunk => {
      chunks.push(chunk);
      size += chunk.length;
      if (size >= maxBytes) finish(false);
    };
    const onEnd = () => finish(true);
    const onError = error => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    stream.on("data", onData);
    stream.once("end", onEnd);
    stream.once("error", onError);
  });
}

module.exports = { readStreamPrefix };
