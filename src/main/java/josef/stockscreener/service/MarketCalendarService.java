package josef.stockscreener.service;

import josef.stockscreener.model.SyncState;
import josef.stockscreener.repository.DailyBarRepository;
import josef.stockscreener.repository.SyncStateRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.List;

@Service
@RequiredArgsConstructor
public class MarketCalendarService {

    public static final ZoneId ET_ZONE = ZoneId.of("America/New_York");
    private static final String HOLIDAY_PREFIX = "HOLIDAY_";

    private final DailyBarRepository dailyBarRepository;
    private final SyncStateRepository syncStateRepository;

    public LocalDate todayEt() {
        return LocalDate.now(ET_ZONE);
    }

    public LocalDate getLatestSyncedTradeDate() {
        LocalDate maxDate = dailyBarRepository.findMaxTradeDate();
        return maxDate != null ? maxDate : previousTradingDay(todayEt());
    }

    public List<LocalDate> getMissingNewTradingDates(LocalDate maxStoredDate) {
        if (maxStoredDate == null) {
            return List.of();
        }
        LocalDate latestCompleted = previousTradingDay(todayEt());
        if (!maxStoredDate.isBefore(latestCompleted)) {
            return List.of();
        }
        List<LocalDate> missing = new ArrayList<>();
        LocalDate cursor = maxStoredDate.plusDays(1);
        while (!cursor.isAfter(latestCompleted)) {
            if (cursor.getDayOfWeek() != DayOfWeek.SATURDAY
                    && cursor.getDayOfWeek() != DayOfWeek.SUNDAY
                    && !isKnownHoliday(cursor)) {
                missing.add(cursor);
            }
            cursor = cursor.plusDays(1);
        }
        return missing;
    }

    public boolean isRthBar(long epochMs) {
        ZonedDateTime et = Instant.ofEpochMilli(epochMs).atZone(ET_ZONE);
        int minuteOfDay = et.getHour() * 60 + et.getMinute();
        int closeMinute = isEarlyClose(et.toLocalDate()) ? (13 * 60) : (16 * 60);
        return minuteOfDay >= (9 * 60 + 30) && minuteOfDay < closeMinute;
    }

    public boolean isEarlyClose(LocalDate etDate) {
        int month = etDate.getMonthValue();
        int day = etDate.getDayOfMonth();
        DayOfWeek dow = etDate.getDayOfWeek();
        // Black Friday (Friday after 4th Thursday of November: Nov 23-29)
        if (month == 11 && dow == DayOfWeek.FRIDAY && day >= 23 && day <= 29) {
            return true;
        }
        // July 3 (if weekday) and Christmas Eve Dec 24 (if weekday)
        if (month == 7 && day == 3 && dow != DayOfWeek.SATURDAY && dow != DayOfWeek.SUNDAY) {
            return true;
        }
        return month == 12 && day == 24 && dow != DayOfWeek.SATURDAY && dow != DayOfWeek.SUNDAY;
    }

    public boolean isKnownHoliday(LocalDate date) {
        return syncStateRepository.existsById(HOLIDAY_PREFIX + date);
    }

    public void markHoliday(LocalDate date) {
        syncStateRepository.save(new SyncState(HOLIDAY_PREFIX + date, "1", Instant.now()));
    }

    public LocalDate previousTradingDay(LocalDate date) {
        LocalDate d = date.minusDays(1);
        while (d.getDayOfWeek() == DayOfWeek.SATURDAY || d.getDayOfWeek() == DayOfWeek.SUNDAY) {
            d = d.minusDays(1);
        }
        return d;
    }

    public LocalDate nextTradingDay(LocalDate date) {
        LocalDate d = date.plusDays(1);
        while (d.getDayOfWeek() == DayOfWeek.SATURDAY || d.getDayOfWeek() == DayOfWeek.SUNDAY) {
            d = d.plusDays(1);
        }
        return d;
    }
}
