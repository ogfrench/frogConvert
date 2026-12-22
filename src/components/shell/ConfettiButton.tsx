import { clsx } from "clsx";
import { triggerConfetti } from "../../effects/Confetti/Confetti.ts";
import { useSmallScreen } from "../lib/useSmallScreen.ts";
import { Button } from "../ui/button.tsx";

/** Floats in the corner, or sits under the footer where a corner would cover the page. */
export function ConfettiButton() {
    const below = useSmallScreen();
    return (
        <Button variant="plain" id="footer-confetti-btn" className={clsx(below && "confetti-below-footer")}
            title="Party time!" aria-label="Launch confetti!" onClick={() => triggerConfetti()}>
            <svg width="19" height="19" viewBox="0 0 19 19" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M2.00176 2H4.00176M3.00176 1V3M9.50176 1L9.00176 3M16.0018 2H18.0018M17.0018 1V3M13.0018 6L12.0018 7M16.0018 10L18.0018 9.5M16.0018 16H18.0018M17.0018 15V17M12.0018 13.518L5.48376 7L1.09376 16.58C1.00699 16.766 0.979555 16.9742 1.01518 17.1763C1.0508 17.3785 1.14776 17.5647 1.29289 17.7099C1.43802 17.855 1.6243 17.952 1.82643 17.9876C2.02856 18.0232 2.23676 17.9958 2.42276 17.909L12.0018 13.518Z" />
            </svg>
        </Button>
    );
}
