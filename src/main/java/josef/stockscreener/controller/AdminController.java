package josef.stockscreener.controller;

import josef.stockscreener.service.AdminService;
import josef.stockscreener.service.ScreenerBackupService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
public class AdminController {

    private final AdminService adminService;
    private final ScreenerBackupService screenerBackupService;

    @GetMapping("/version")
    public Map<String, String> getVersion() {
        return Map.of("version", adminService.getVersionText());
    }

    @GetMapping("/backup/status")
    public ScreenerBackupService.BackupStatusDto getBackupStatus() {
        return screenerBackupService.getBackupStatus();
    }

    @PostMapping("/backup/screener")
    public ScreenerBackupService.BackupStatusDto backupScreenerNow() {
        return screenerBackupService.backupScreenerData();
    }

    @PostMapping("/backup/screener/restore")
    public ResponseEntity<ScreenerBackupService.BackupStatusDto> restoreScreenerBackup() {
        return ResponseEntity.ok(adminService.restoreScreenerBackup());
    }

    @DeleteMapping("/database")
    public ResponseEntity<Map<String, Object>> clearDatabase() {
        adminService.clearDatabase();
        return ResponseEntity.ok(Map.of("cleared", true));
    }

    @PostMapping("/shutdown")
    public ResponseEntity<Map<String, Object>> shutdownServer() {
        adminService.shutdown();
        return ResponseEntity.ok(Map.of("shuttingDown", true));
    }
}
