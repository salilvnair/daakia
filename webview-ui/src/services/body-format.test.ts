import { describe, it, expect } from 'vitest';
import { formatBody, singleLineBody, singleLineGraphQL, formatXml, canFormat } from './body-format';

describe('Format and Single line, one way for every protocol', () => {
  it('JSON both ways, templates kept where they were', () => {
    const one = '{"a":1,"n":{{randomInt 1 9}},"s":"hi {{name}}"}';
    const pretty = formatBody(one, 'json')!;
    expect(pretty).toContain('\n  "a": 1,');
    expect(pretty).toContain('"n": {{randomInt 1 9}}');
    expect(singleLineBody(pretty, 'json')).toBe(one);
  });

  it('leaves text it cannot read alone', () => {
    expect(formatBody('{"a": ', 'json')).toBeNull();
    expect(singleLineBody('not xml', 'xml')).toBeNull();
    expect(formatBody('   ', 'graphql')).toBeNull();
  });

  it('XML: an element with its text stays on one line, and indents by element', () => {
    const xml = '<a><b>1</b><c><d/></c></a>';
    expect(formatXml(xml)).toBe('<a>\n  <b>1</b>\n  <c>\n    <d/>\n  </c>\n</a>');
    expect(singleLineBody(formatXml(xml), 'xml')).toBe(xml);
  });

  it('GraphQL on one line: comments gone, strings untouched', () => {
    const q = `# who
query User($id: ID!) {
  user(id: $id, note: "two  spaces # not a comment") {
    name
    ... on Admin { level }
  }
}`;
    expect(singleLineGraphQL(q)).toBe('query User($id:ID!){user(id:$id,note:"two  spaces # not a comment"){name ... on Admin{level}}}');
  });

  it('knows which editors it can format', () => {
    expect(canFormat('json')).toBe(true);
    expect(canFormat('xml')).toBe(true);
    expect(canFormat('graphql')).toBe(true);
    expect(canFormat('plaintext')).toBe(false);
  });
});
