import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import styles from './assistant-markdown.module.css'

export function AssistantMarkdown({ content, streaming = false }: { content: string; streaming?: boolean }) {
  return (
    <div className={`${styles.content} ${streaming ? styles.streaming : ''}`}>
      <Markdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
          img: ({ alt }) => <span>{alt}</span>,
        }}
      >
        {content}
      </Markdown>
    </div>
  )
}
