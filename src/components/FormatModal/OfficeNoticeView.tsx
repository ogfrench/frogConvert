import { useStore } from "../lib/useStore.ts";
import { Button } from "../ui/button.tsx";
import { convertLimited, dismissOfficeNotice, officeNotice, toggleOfficeDownload } from "./officeNotice.ts";

export function OfficeNoticeView({ onConvert }: { onConvert: () => void }) {
    const { open, title, text, desktop, download, limited } = useStore(officeNotice);
    return (
        <div id="libreoffice-notice" className="convert-notice" hidden={!open}>
            {desktop && (
                <Button variant="close" size="md" className="convert-notice-dismiss" id="libreoffice-notice-dismiss"
                    aria-label="Dismiss" onClick={dismissOfficeNotice}>×</Button>
            )}
            <div className="convert-notice-body">
                <strong className="convert-notice-title">{title}</strong>
                <p className="convert-notice-text">{text}</p>
            </div>
            {desktop && (
                <a className="convert-notice-link" href="https://www.libreoffice.org/download/download-libreoffice/"
                    target="_blank" rel="noopener noreferrer">Get LibreOffice →</a>
            )}
            {download && (
                <Button variant="plain" id="office-engine-download" className="convert-notice-link" onClick={toggleOfficeDownload}>{download}</Button>
            )}
            {limited && (
                <Button variant="plain" id="office-limited-convert" className="convert-notice-secondary"
                    onClick={() => convertLimited(onConvert)}>Try limited conversion</Button>
            )}
        </div>
    );
}
