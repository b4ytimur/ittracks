// The model that reads speech: NVIDIA Nemotron 3.5 ASR streaming (0.6B), in the form sherpa-onnx runs, which gives words
// about half a second behind the voice, with punctuation, and finds out the language by itself. Its licence
// (OpenMDW-1.1) allows any use. The files are pinned to one version, each with its checksum.
export interface Model {
	name: string;
	files: { name: string; url: string; bytes: number; sha256: string }[];
}

const FROM = 'https://huggingface.co/csukuangfj2/sherpa-onnx-nemotron-3.5-asr-streaming-0.6b-560ms-int8-2026-06-11/resolve/ab43d895f5985b1bbab8b6eac8607fcdc05343f3/';
const file = (name: string, bytes: number, sha256: string) => ({ name, url: FROM + name, bytes, sha256 });

export const MODEL: Model = {
	name: 'nemotron-3.5-560ms',
	files: [
		file('encoder.int8.onnx', 657601403, '012e9321373af99021415e0b0eb3ec827b4be3153be6f30d9b448fe65e896e68'),
		file('decoder.int8.onnx', 14978075, '19f9c98fc6d0a2c33a65a43b36fdb2e914c26c0aa9764be3aebc502a1e982fb0'),
		file('joiner.int8.onnx', 9504438, '4101c7c679a0bc30483794b27a059e34e79232aa2068d78d51231a22c8b0d7ce'),
		file('tokens.txt', 131440, '729cc103155bafa785f9cd45746cd41cabe97eab7182fc04d594129587958f8a')
	]
};
