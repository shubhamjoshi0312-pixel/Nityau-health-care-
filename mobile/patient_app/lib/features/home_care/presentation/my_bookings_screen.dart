import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_radius.dart';
import '../../../core/widgets/error_card.dart';
import '../../../core/widgets/loading_indicator.dart';
import '../domain/home_care_booking.dart';
import 'booking_details_screen.dart';
import 'home_care_notifier.dart';

class MyBookingsScreen extends ConsumerStatefulWidget {
  const MyBookingsScreen({super.key});

  @override
  ConsumerState<MyBookingsScreen> createState() => _MyBookingsScreenState();
}

class _MyBookingsScreenState extends ConsumerState<MyBookingsScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      ref.read(homeCareNotifierProvider.notifier).loadBookings();
    });
  }

  Color _getStatusColor(HomeCareBookingStatus status) {
    switch (status) {
      case HomeCareBookingStatus.requested:
      case HomeCareBookingStatus.paymentPending:
        return const Color(0xFFE65100);
      case HomeCareBookingStatus.paid:
      case HomeCareBookingStatus.assigned:
      case HomeCareBookingStatus.accepted:
      case HomeCareBookingStatus.inProgress:
        return AppColors.primary;
      case HomeCareBookingStatus.completed:
        return const Color(0xFF2E7D32);
      case HomeCareBookingStatus.cancelled:
      case HomeCareBookingStatus.refunded:
        return AppColors.error;
      default:
        return AppColors.onSurfaceVariant;
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(homeCareNotifierProvider);

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text('My Home Care Bookings'),
        backgroundColor: Colors.white,
        foregroundColor: AppColors.onBackground,
        elevation: 0,
      ),
      body: SafeArea(
        child: switch (state) {
          HomeCareInitial() || HomeCareLoading() => const LoadingIndicator(message: 'Loading bookings...'),
          HomeCareError(message: final msg) => Padding(
              padding: const EdgeInsets.all(24.0),
              child: Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    ErrorCard(message: msg),
                    const SizedBox(height: 16),
                    ElevatedButton(
                      onPressed: () => ref.read(homeCareNotifierProvider.notifier).loadBookings(),
                      child: const Text('Retry'),
                    ),
                  ],
                ),
              ),
            ),
          HomeCareLoaded(bookings: final list) => _buildBookingsList(list),
        },
      ),
    );
  }

  Widget _buildBookingsList(List<HomeCareBooking> bookings) {
    if (bookings.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(32.0),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.calendar_month_outlined, size: 64, color: AppColors.onSurfaceVariant.withOpacity(0.4)),
              const SizedBox(height: 16),
              const Text(
                'No Home Care Bookings Found',
                style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: AppColors.onBackground),
              ),
              const SizedBox(height: 8),
              const Text(
                'You have not requested any home healthcare services yet.',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 13, color: AppColors.onSurfaceVariant),
              ),
            ],
          ),
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: () => ref.read(homeCareNotifierProvider.notifier).loadBookings(),
      child: ListView.separated(
        padding: const EdgeInsets.all(20),
        itemCount: bookings.length,
        separatorBuilder: (_, __) => const SizedBox(height: 14),
        itemBuilder: (context, idx) {
          final b = bookings[idx];
          final statusColor = _getStatusColor(b.status);

          return InkWell(
            onTap: () {
              Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => BookingDetailsScreen(booking: b)),
              );
            },
            borderRadius: BorderRadius.circular(AppRadius.card),
            child: Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(AppRadius.card),
                border: Border.all(color: AppColors.outlineVariant),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          color: AppColors.primaryContainer,
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(
                          b.bookingReference,
                          style: const TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.bold,
                            color: AppColors.primary,
                          ),
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          color: statusColor.withOpacity(0.12),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(
                          b.statusLabel,
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.bold,
                            color: statusColor,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Text(
                    b.serviceTypeLabel,
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.bold,
                      color: AppColors.onBackground,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Row(
                    children: [
                      const Icon(Icons.access_time, size: 14, color: AppColors.onSurfaceVariant),
                      const SizedBox(width: 4),
                      Text(
                        '${b.shiftTypeLabel} (${b.startTimeDisplay} - ${b.endTimeDisplay})',
                        style: const TextStyle(fontSize: 12, color: AppColors.onSurfaceVariant),
                      ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Row(
                    children: [
                      const Icon(Icons.event, size: 14, color: AppColors.onSurfaceVariant),
                      const SizedBox(width: 4),
                      Text(
                        'Scheduled: ${b.serviceDate}',
                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.onBackground),
                      ),
                    ],
                  ),
                  const Divider(height: 20),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        '${b.city}, ${b.pincode}',
                        style: const TextStyle(fontSize: 12, color: AppColors.onSurfaceVariant),
                      ),
                      const Row(
                        children: [
                          Text('Details', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: AppColors.primary)),
                          Icon(Icons.chevron_right, size: 16, color: AppColors.primary),
                        ],
                      ),
                    ],
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}
