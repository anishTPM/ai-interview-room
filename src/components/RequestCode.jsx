import { useState } from 'react';
import { messageUrl, requestMessage } from '../lib/codeRequest.js';

/**
 * A button that opens a LinkedIn message to the site owner and copies a ready-written request to paste there.
 * @param {{ owner: { name?: string, linkedin: string } }} props
 */
export default function RequestCode({ owner }) {
  const [clicked, setClicked] = useState(false);
  const [copied, setCopied] = useState(false);
  const message = requestMessage(owner.name);

  const copyMessage = async () => {
    setClicked(true);
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
    } catch {
      setCopied(false); // the browser blocked copying: the message is shown below to copy by hand
    }
  };

  return (
    <>
      <a className="btn-line request-code" href={messageUrl(owner.linkedin)} target="_blank" rel="noreferrer" onClick={copyMessage}>
        Request code
      </a>
      <p className="request-note" role="status">
        {clicked && (
          <>
            {copied ? 'Message copied. Paste it into the LinkedIn chat:' : 'Send this message on LinkedIn:'} “{message}” If the chat does not open, use{' '}
            <a href={owner.linkedin} target="_blank" rel="noreferrer">
              {owner.name ? `${owner.name}’s profile` : 'the profile'}
            </a>
            .
          </>
        )}
      </p>
    </>
  );
}
