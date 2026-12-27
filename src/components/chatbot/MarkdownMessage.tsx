'use client';

import ReactMarkdown, { Components } from 'react-markdown';
import { motion } from 'framer-motion';

interface MarkdownMessageProps {
    content: string;
    animate?: boolean;
    messageId?: string;
    isStreaming?: boolean;
}

// react-markdown includes a syntax-tree node that is not a DOM attribute.
function htmlProps<T extends { node?: unknown }>(props: T) {
    const attributes = { ...props };
    delete attributes.node;
    return attributes;
}

const components: Components = {
    h1: (props) => <h1 className="text-2xl font-bold mb-3 mt-4 text-gray-900 dark:text-white" {...htmlProps(props)} />,
    h2: (props) => <h2 className="text-xl font-bold mb-3 mt-3 text-gray-900 dark:text-white" {...htmlProps(props)} />,
    h3: (props) => <h3 className="text-lg font-semibold mb-2 mt-2 text-gray-800 dark:text-gray-100" {...htmlProps(props)} />,
    p: (props) => <p className="mb-2 leading-relaxed text-gray-800 dark:text-gray-200" {...htmlProps(props)} />,
    ul: (props) => <ul className="list-disc list-inside mb-3 space-y-1.5 ml-2" {...htmlProps(props)} />,
    ol: (props) => <ol className="list-decimal list-inside mb-3 space-y-1.5 ml-2" {...htmlProps(props)} />,
    li: (props) => <li className="text-gray-800 dark:text-gray-200 leading-relaxed" {...htmlProps(props)} />,
    strong: (props) => <strong className="font-bold text-gray-900 dark:text-white" {...htmlProps(props)} />,
    em: (props) => <em className="italic text-gray-800 dark:text-gray-200" {...htmlProps(props)} />,
    code: (props) =>
        !props.className?.includes('language-') && !String(props.children).includes('\n') ? (
            <code className="bg-gray-100 dark:bg-gray-700 px-1.5 py-0.5 rounded text-sm font-mono text-blue-600 dark:text-blue-400" {...htmlProps(props)} />
        ) : (
            <code className="block bg-gray-100 dark:bg-gray-800 p-3 rounded-lg text-sm font-mono overflow-x-auto mb-3 text-gray-800 dark:text-gray-200" {...htmlProps(props)} />
        ),
    blockquote: (props) => (
        <blockquote
            className="border-l-4 border-blue-500 dark:border-blue-400 pl-4 py-2 my-3 bg-blue-50 dark:bg-blue-950/30 text-gray-700 dark:text-gray-300 italic"
            {...htmlProps(props)}
        />
    ),
    a: (props) => (
        <a className="text-blue-600 dark:text-blue-400 hover:underline font-medium" target="_blank" rel="noopener noreferrer" {...htmlProps(props)} />
    ),
    hr: (props) => <hr className="my-4 border-gray-300 dark:border-gray-600" {...htmlProps(props)} />,
};

export function MarkdownMessage({ content, isStreaming = false }: MarkdownMessageProps) {
    return (
        <div className="markdown-content prose prose-sm dark:prose-invert max-w-none">
            <ReactMarkdown components={components}>{content}</ReactMarkdown>
            {isStreaming && (
                <motion.span
                    animate={{ opacity: [1, 0, 1] }}
                    transition={{ duration: 0.8, repeat: Infinity }}
                    className="inline-block w-1.5 h-4 bg-blue-600 dark:bg-blue-400 ml-0.5 align-middle"
                />
            )}
        </div>
    );
}