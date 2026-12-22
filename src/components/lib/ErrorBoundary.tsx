import { Component, type ReactNode } from "react";

/** A throw while rendering would otherwise unmount the whole root and leave nothing on screen. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
    state = { failed: false };

    static getDerivedStateFromError() {
        return { failed: true };
    }

    render() {
        if (!this.state.failed) return this.props.children;
        return (
            <div role="alert" className="popup-scroll">
                <p>Something went wrong here. Reload to try again.</p>
                <button className="btn-primary" onClick={() => location.reload()}>Reload</button>
            </div>
        );
    }
}
