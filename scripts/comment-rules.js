const MAX_LINES = 2;
const MAX_BLOCK_LINES = 5;
const LEFTOVER = /\b(TODO|FIXME|XXX|HACK)\b/;
const SWITCHED_OFF_CODE = /^\s*(?:const|let|var|return|if \(|await|import|export|console\.)\s?.*[;{(]\s*$/m;

/** Joins `//` lines that follow each other, because a reader sees them as one comment. */
function groups(comments) {
  const result = [];
  for (const comment of comments) {
    const last = result.at(-1)?.at(-1);
    const continues =
      last?.type === 'Line' && comment.type === 'Line' && comment.loc.start.line === last.loc.end.line + 1;
    if (continues) result.at(-1).push(comment);
    else result.push([comment]);
  }
  return result;
}

/** Type descriptions for the editor (`@param` and friends) are not counted as prose. */
function proseLines(group) {
  if (group[0].type === 'Line') return group.map((comment) => comment.value);
  const lines = group[0].value.split('\n').map((line) => line.replace(/^\s*\*?\s?/, ''));
  const firstTag = lines.findIndex((line) => line.startsWith('@'));
  return (firstTag < 0 ? lines : lines.slice(0, firstTag)).filter((line) => line.trim() !== '');
}

const shortComments = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {
      long: 'A comment has at most {{ max }} lines, this one has {{ count }}. Say only why.',
      leftover: 'Finish the work or open an issue instead of leaving a note in the code.',
      code: 'Remove switched-off code. Git remembers the old version.',
    },
  },
  create(context) {
    return {
      Program() {
        for (const group of groups(context.sourceCode.getAllComments())) {
          const lines = proseLines(group);
          const max = group[0].type === 'Line' ? MAX_LINES : MAX_BLOCK_LINES;
          const loc = { start: group[0].loc.start, end: group.at(-1).loc.end };
          if (lines.length > max) {
            context.report({ loc, messageId: 'long', data: { max, count: lines.length } });
          }
          const prose = lines.join('\n');
          if (LEFTOVER.test(prose)) context.report({ loc, messageId: 'leftover' });
          if (SWITCHED_OFF_CODE.test(prose)) context.report({ loc, messageId: 'code' });
        }
      },
    };
  },
};

export default { rules: { 'short-comments': shortComments } };
