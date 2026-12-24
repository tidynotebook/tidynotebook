/**
 * Limits the memory of the image library in this process.
 *
 * The WebAssembly build of libvips allocates one memory of at most 2 GiB while
 * it loads, and no option of it sets less. So this module must run before the
 * library loads. An allocation over the limit fails inside the library, which
 * then reports that it is out of memory.
 */
type MemoryDescriptor = {
  readonly initial: number;
  readonly maximum?: number;
  readonly shared?: boolean;
};

// The types of Node do not state this global object of the engine.
declare const WebAssembly: {
  Memory: new (descriptor: MemoryDescriptor) => object;
};

const pageBytes = 65_536;
const pages = Math.floor(Number(process.argv[4]) / pageBytes);
if (!(pages > 0))
  throw new Error('The image worker needs a memory limit in bytes.');

WebAssembly.Memory = class extends WebAssembly.Memory {
  constructor(descriptor: MemoryDescriptor) {
    super({
      ...descriptor,
      maximum: Math.min(descriptor.maximum ?? pages, pages),
    });
  }
};
