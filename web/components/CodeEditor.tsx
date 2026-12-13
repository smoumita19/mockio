import { useEffect, useRef } from 'react';
import { EditorView, basicSetup } from 'codemirror';
import { java } from '@codemirror/lang-java';
import { python } from '@codemirror/lang-python';
import { javascript } from '@codemirror/lang-javascript';
import type { Language } from '../../shared/types';

const LANG_EXT = { java, python, javascript: () => javascript() };
import { HighlightStyle, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { keymap } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';

// Colors come from CSS variables, so they follow light and dark mode.
const COLORS = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword], color: 'var(--code-keyword)' },
  { tag: [t.string, t.special(t.string), t.character], color: 'var(--good)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--warn)' },
  { tag: [t.comment, t.meta], color: 'var(--muted)', fontStyle: 'italic' },
  { tag: [t.typeName, t.className, t.function(t.definition(t.variableName)), t.function(t.propertyName), t.definition(t.propertyName)], color: 'var(--info)' },
  { tag: t.invalid, color: 'var(--bad)' },
]);

export default function CodeEditor({ value, onChange, readOnly, language = 'java' }: { value: string; onChange?: (v: string) => void; readOnly?: boolean; language?: Language }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const cb = useRef(onChange);
  cb.current = onChange;

  useEffect(() => {
    view.current = new EditorView({
      doc: value,
      parent: host.current!,
      extensions: [
        basicSetup,
        LANG_EXT[language](),
        syntaxHighlighting(COLORS),
        indentUnit.of(language === 'javascript' ? '  ' : '    '),
        keymap.of([indentWithTab]),
        EditorView.editable.of(!readOnly),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) cb.current?.(u.state.doc.toString());
        }),
      ],
    });
    return () => view.current?.destroy();
  }, [language]);

  // External value changes (e.g. reset to starter).
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value]);

  return <div className="editor" ref={host} />;
}
