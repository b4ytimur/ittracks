// @ts-nocheck: it runs by itself, handed to node as text (sherpa.ts), and has no types to go by.
// The speech engine in a process of its own (sherpa.ts starts it): reading a second of speech keeps a processor busy, and
// an engine that breaks takes only itself down. It is asked by messages { n, id, sound?, end?, drop? } and answers each
// one that isn't a drop with { n, words } or { n, failed }.
const [, library, dir, threads] = process.argv;
const { OnlineRecognizer } = require(library);
const file = (name) => require('node:path').join(dir, name);

const recognizer = new OnlineRecognizer({
	featConfig: { sampleRate: 16000, featureDim: 128 },
	modelConfig: {
		transducer: { encoder: file('encoder.int8.onnx'), decoder: file('decoder.int8.onnx'), joiner: file('joiner.int8.onnx') },
		tokens: file('tokens.txt'),
		numThreads: Number(threads),
		provider: 'cpu'
	},
	decodingMethod: 'greedy_search',
	enableEndpoint: false
});
const silence = (seconds) => new Float32Array(16000 * seconds);
/** Heard before the first sound: without it the model often loses the first word of somebody who starts at once. */
const BEFORE = silence(0.3);
/** Heard after the last one: the model gives the last word only then. */
const AFTER = silence(1.2);

const streams = new Map();
function answer({ id, sound, end }) {
	let s = streams.get(id);
	if (!s) {
		streams.set(id, (s = recognizer.createStream()));
		s.acceptWaveform({ samples: BEFORE, sampleRate: 16000 });
	}
	if (sound?.length) s.acceptWaveform({ samples: sound, sampleRate: 16000 });
	if (end) {
		s.acceptWaveform({ samples: AFTER, sampleRate: 16000 });
		s.inputFinished();
		streams.delete(id);
	}
	while (recognizer.isReady(s)) recognizer.decode(s);
	return recognizer.getResult(s).text;
}
process.on('message', (m) => {
	if (m.drop) return void streams.delete(m.id);
	try {
		process.send({ n: m.n, words: answer(m) });
	} catch (e) {
		streams.delete(m.id);
		process.send({ n: m.n, failed: String(e) });
	}
});
// The app is gone, however it went.
process.on('disconnect', () => process.exit());
