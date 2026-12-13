/** Plain text in which `code` between backticks is shown as code. */
export default function CodeText({ text }: { text: string }) {
  return <>{text.split(/`([^`\n]+)`/).map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))}</>;
}
