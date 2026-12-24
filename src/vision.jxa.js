// Runs inside osascript on a Mac: reads the text in a picture with the system's own Vision framework.
// Arguments: the picture, "auto" or a list of languages such as "ja-JP,en-US", and "processor" to do without the Neural Engine.
ObjC.import('Vision');
ObjC.import('AppKit');

function run(argv) {
  const image = $.NSImage.alloc.initWithContentsOfFile(argv[0]);
  if (image.isNil()) throw new Error('not a picture');
  const size = image.representations.objectAtIndex(0);
  const handler = $.VNImageRequestHandler.alloc.initWithURLOptions($.NSURL.fileURLWithPath(argv[0]), $());
  const request = $.VNRecognizeTextRequest.alloc.init;
  request.recognitionLevel = 0; // accurate
  request.usesLanguageCorrection = true;
  request.usesCPUOnly = argv[2] === 'processor';
  if (argv[1] === 'auto') request.automaticallyDetectsLanguage = true;
  else {
    const known = ObjC.deepUnwrap(request.supportedRecognitionLanguagesAndReturnError($()));
    const wrong = argv[1].split(',').find((name) => !known.some((k) => k === name || k.split('-')[0] === name));
    if (wrong !== undefined) throw new Error(`macOS does not know the language "${wrong}", only ${known.join(', ')}`);
    request.recognitionLanguages = $(argv[1].split(','));
  }
  // The reason of a failure is not asked for: reading an NSError back crashes osascript.
  if (!handler.performRequestsError($([request]), $())) throw new Error('busy');
  const lines = [];
  for (let i = 0; i < request.results.count; i++) {
    const seen = request.results.objectAtIndex(i);
    const best = seen.topCandidates(1).objectAtIndex(0);
    const { origin, size: box } = seen.boundingBox;
    lines.push({
      text: ObjC.unwrap(best.string),
      confidence: best.confidence,
      x: origin.x,
      y: 1 - origin.y - box.height,
      width: box.width,
      height: box.height,
    });
  }
  return JSON.stringify({ width: Number(size.pixelsWide), height: Number(size.pixelsHigh), lines });
}
