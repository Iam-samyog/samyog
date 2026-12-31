import { useState } from 'react';
import emailjs from '@emailjs/browser';

const env = import.meta.env;

export default function ContactForm() {
  const [status, setStatus] = useState('idle');

  const send = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    setStatus('sending');
    try {
      if (!env.VITE_EMAILJS_SERVICE_ID || !env.VITE_EMAILJS_TEMPLATE_ID || !env.VITE_EMAILJS_PUBLIC_KEY) {
        throw new Error('EmailJS environment variables are missing');
      }
      await emailjs.sendForm(env.VITE_EMAILJS_SERVICE_ID, env.VITE_EMAILJS_TEMPLATE_ID, form, { publicKey: env.VITE_EMAILJS_PUBLIC_KEY });
      form.reset();
      setStatus('sent');
    } catch (err) {
      console.error(err);
      setStatus('failed');
    }
  };

  return (
    <form onSubmit={send}>
      <label>Name<input name="name" autoComplete="name" required /></label>
      <label>Email<input name="email" type="email" autoComplete="email" required /></label>
      <label className="wide">Subject<input name="subject" required /></label>
      <label className="wide">Message<textarea name="message" rows="4" required /></label>
      <button type="submit" disabled={status === 'sending'}>{status === 'sending' ? 'Sending' : 'Send message'}</button>
      <p role="status">
        {status === 'sent' && 'Message sent. Thank you.'}
        {status === 'failed' && 'Your message didn’t send. Try again, or reach me on LinkedIn.'}
      </p>
    </form>
  );
}
