import { Button } from '../components/ui.jsx'

// Native Gruntz handles onboarding and account management, including guest profiles.
export default function Login() {
  return <main className="view">
    <h1>Gruntz</h1>
    <p>Your training and meals could not load.</p>
    <Button variant="primary" onClick={() => window.location.reload()}>Try again</Button>
  </main>
}
