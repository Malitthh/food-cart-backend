/** Starts to answer requests, and stops cleanly on Ctrl+C or when the host asks. */
export function listen({ app, store, port, host, log = console }) {
  return new Promise((resolve, reject) => {
    const server = app.listen({ port, host }, (error) => {
      if (error) return reject(error);
      return resolve(server.address().port);
    });
    const stop = () => server.close(() => store.close().then(() => log.info('Stopped.')));
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
}

/** A clear last line instead of a long stack when the program cannot start. */
export function stopWithMessage(error) {
  const busy = error.code === 'EADDRINUSE' && `Port ${error.port} is in use. Stop that program or set PORT.`;
  // Libraries may still have timers running, so end the program as soon as the message is out.
  process.stderr.write(`Cannot start: ${busy || error.message}\n`, () => process.exit(1));
}
