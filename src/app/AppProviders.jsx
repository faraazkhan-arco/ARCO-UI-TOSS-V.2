import { AuthProvider } from '@context/AuthContext';
import { FileUploadProvider } from '@context/FileUploadContext';
import { PinnedLinksProvider } from '@context/PinnedLinksContext';
import { SidebarProvider } from '@context/SidebarContext';
import { ThemeProvider } from '@context/ThemeContext';
import { ToastProvider } from '@context/ToastContext';

export function AppProviders({ children }) {
  return (
    <ThemeProvider>
      <ToastProvider>
        <FileUploadProvider>
          <AuthProvider>
            <SidebarProvider>
              <PinnedLinksProvider>{children}</PinnedLinksProvider>
            </SidebarProvider>
          </AuthProvider>
        </FileUploadProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default AppProviders;
