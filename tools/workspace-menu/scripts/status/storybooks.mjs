import { connect } from 'node:net';

const STORYBOOKS = [
  { project: 'boilerplate', port: 6006 },
  { project: 'oh-save-me', port: 6007 },
  { project: 'papikapi', port: 6008 },
];
const CONNECT_TIMEOUT_MS = 1000;

function isListening(port) {
  return new Promise((resolve) => {
    const socket = connect({ host: 'localhost', port, autoSelectFamily: true });
    const settleWith = (listening) => {
      socket.destroy();
      resolve(listening);
    };
    socket.setTimeout(CONNECT_TIMEOUT_MS, () => settleWith(false));
    socket.once('connect', () => settleWith(true));
    socket.once('error', () => settleWith(false));
  });
}

async function readStorybook({ project, port }) {
  return { project, port, running: await isListening(port) };
}

export function readStorybooks() {
  return Promise.all(STORYBOOKS.map(readStorybook));
}
