import { runWhatIf, type WhatIfRequest } from './whatif';

self.onmessage = (e: MessageEvent<WhatIfRequest>) => {
  const results = runWhatIf(e.data, (done, total) => {
    if (done % 5 === 0) self.postMessage({ type: 'progress', done, total });
  });
  self.postMessage({ type: 'done', results });
};
