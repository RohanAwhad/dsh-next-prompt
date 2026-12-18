export const route = { provider: 'fixture-local', model: 'scripted' };
export const resultPath = '/api/dsh-next-prompt/v1/result';
// [admitted synthetic user text, final foreground answer, expected side text]
export const cases = {
  bench: ['Tell me about a teal bench.', 'The teal bench seats two.', 'What would the teal bench cost?'],
  edited: ['What would the teal bench weigh?', 'The bench weighs twenty kilograms.', 'Would the bench fit outside?'],
  thanks: ['Thanks.', "You're welcome.", 'What should we try next?'],
  prefix: ['Show me a matching prefix.', 'Here is a matching example.', 'Please measure the bench.'],
  delayed: ['Delay this suggestion.', 'The foreground finishes before the suggestion.', 'Please preserve my draft.'],
  escape: ['Give me a dismissible suggestion.', 'Here is a dismissible example.', 'Is there a simpler example?'],
  menu: ['Show me the model command.', 'Use the model picker.', '/model is the command I meant.'],
  noMatch: ['Show me an unmatched command.', 'Here is an unmatched command.', '/zzfixtureonly has no native matches.'],
  old: ['Hold the older A result.', 'Session A has finished its older turn.', 'Obsolete A must never be offered.'],
  b: ['Show the B result.', 'Session B has finished.', 'This belongs only in B.'],
  newer: ['Show the newer A result.', 'Session A has finished its newer turn.', 'This is the newest A suggestion.'],
  fail: ['Fail this side call.', 'The foreground still works.', ''],
  short: ['Show the short layout example.', 'The short layout example is ready.', 'Could you show the next step?'],
  rtl: ['Show the RTL layout example.', 'The RTL layout example is ready.', 'هل يمكنك شرح الخطوة التالية؟ (Tab 42)'],
  wrapped: ['Show the wrapped layout example.', 'The wrapped layout example is ready.',
    'Could you compare the teal bench with the cedar bench and explain which would be easier to maintain outdoors through several rainy seasons? Please include a simple cleaning routine, a brief note about protecting the wood, and an estimate of how often I would need to do the work.'],
  recover: ['Recover after the failure.', 'The foreground recovered.', 'This editable draft survives unload.'],
  unload: ['Hold a job through unload.', 'Ready to unload with a pending job.', 'This arrived after unload.'],
  disabled: ['Send after unloading.', 'The unmodified composer still works.', 'Not after unload.'],
  'flash-offer': ['Show me a Flash fixture example.', 'The Flash fixture example is ready.', 'Could you compare two examples?'],
  'flash-legacy': ['Fixture-only legacy control: omit side reasoning effort.', 'The legacy fixture foreground finished at Max.', ''],
  'flash-truncated': ['Run the ordinary Flash truncation case.', 'The truncation fixture foreground finished at Max.', 'Could you compare the'],
};

export const flashRoute = { provider: 'deepseek-official', model: 'deepseek-flash' };
export const flashCases = ['flash-offer', 'flash-legacy', 'flash-truncated'];
