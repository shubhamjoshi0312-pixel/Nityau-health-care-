import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_radius.dart';
import '../../../core/widgets/error_card.dart';
import '../../../core/widgets/loading_indicator.dart';
import '../data/home_care_repository.dart';
import '../domain/patient_shift_otp.dart';
import 'home_care_notifier.dart';

class ShiftOtpScreen extends ConsumerStatefulWidget {
  final String bookingId;
  final String bookingReference;

  const ShiftOtpScreen({
    super.key,
    required this.bookingId,
    required this.bookingReference,
  });

  @override
  ConsumerState<ShiftOtpScreen> createState() => _ShiftOtpScreenState();
}

class _ShiftOtpScreenState extends ConsumerState<ShiftOtpScreen> {
  bool _isLoading = true;
  PatientShiftOtp? _otpData;
  String? _errorMessage;

  @override
  void initState() {
    super.initState();
    _loadShiftOtp();
  }

  Future<void> _loadShiftOtp() async {
    setState(() {
      _isLoading = true;
      _errorMessage = null;
    });

    try {
      final repository = ref.read(homeCareRepositoryProvider);
      final data = await repository.getShiftOtp(widget.bookingId);
      if (mounted) {
        setState(() {
          _otpData = data;
          _isLoading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _errorMessage = e.toString().replaceFirst('Exception: ', '');
          _isLoading = false;
        });
      }
    }
  }

  Widget _buildOtpDigits(String otp) {
    final digits = otp.padRight(6, '•').split('');
    return Row(
      mainAxisAlignment: MainAxisAlignment.center,
      children: digits.map((digit) {
        return Container(
          width: 44,
          height: 56,
          margin: const EdgeInsets.symmetric(horizontal: 5),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: AppColors.primary, width: 2),
            boxShadow: [
              BoxShadow(
                color: AppColors.primary.withOpacity(0.08),
                blurRadius: 8,
                offset: const Offset(0, 3),
              ),
            ],
          ),
          alignment: Alignment.center,
          child: Text(
            digit,
            style: const TextStyle(
              fontSize: 26,
              fontWeight: FontWeight.bold,
              color: AppColors.primary,
            ),
          ),
        );
      }).toList(),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text('Shift Verification OTP'),
        backgroundColor: Colors.white,
        elevation: 0,
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            tooltip: 'Refresh OTP',
            onPressed: _loadShiftOtp,
          ),
        ],
      ),
      body: SafeArea(
        child: Builder(
          builder: (context) {
            if (_isLoading) {
              return const Center(child: LoadingIndicator(message: 'Loading active shift OTP...'));
            }

            if (_errorMessage != null) {
              return Center(
                child: Padding(
                  padding: const EdgeInsets.all(24.0),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Icon(
                        Icons.hourglass_empty_rounded,
                        size: 64,
                        color: AppColors.onSurfaceVariant.withOpacity(0.6),
                      ),
                      const SizedBox(height: 16),
                      Text(
                        'No Active Shift OTP',
                        style: Theme.of(context).textTheme.titleLarge?.copyWith(
                              fontWeight: FontWeight.bold,
                            ),
                      ),
                      const SizedBox(height: 10),
                      Text(
                        _errorMessage!,
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                          fontSize: 14,
                          color: AppColors.onSurfaceVariant,
                          height: 1.4,
                        ),
                      ),
                      const SizedBox(height: 24),
                      ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.primary,
                          padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 12),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                        onPressed: _loadShiftOtp,
                        icon: const Icon(Icons.refresh, color: Colors.white),
                        label: const Text(
                          'Check Again',
                          style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold),
                        ),
                      ),
                    ],
                  ),
                ),
              );
            }

            final otpData = _otpData!;
            final isStart = otpData.isStartOtp;

            return SingleChildScrollView(
              padding: const EdgeInsets.all(24),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  const SizedBox(height: 12),
                  // Booking Reference Badge
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                    decoration: BoxDecoration(
                      color: AppColors.primary.withOpacity(0.08),
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: Text(
                      'Booking Reference: ${otpData.bookingReference}',
                      style: const TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.bold,
                        color: AppColors.primary,
                      ),
                    ),
                  ),

                  const SizedBox(height: 24),

                  // Purpose Card
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: isStart ? Colors.blue.shade50 : Colors.green.shade50,
                      borderRadius: BorderRadius.circular(AppRadius.md),
                      border: Border.all(
                        color: isStart ? Colors.blue.shade200 : Colors.green.shade200,
                      ),
                    ),
                    child: Row(
                      children: [
                        Icon(
                          isStart ? Icons.play_circle_outline : Icons.check_circle_outline,
                          color: isStart ? Colors.blue.shade800 : Colors.green.shade800,
                          size: 26,
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                isStart ? 'Start Shift OTP' : 'End Shift OTP',
                                style: TextStyle(
                                  fontSize: 15,
                                  fontWeight: FontWeight.bold,
                                  color: isStart ? Colors.blue.shade900 : Colors.green.shade900,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                isStart
                                    ? 'Provide this code to attending staff to begin duty.'
                                    : 'Provide this code to attending staff to conclude duty.',
                                style: TextStyle(
                                  fontSize: 12,
                                  color: isStart ? Colors.blue.shade700 : Colors.green.shade700,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),

                  const SizedBox(height: 32),

                  // OTP Digits Display
                  _buildOtpDigits(otpData.otp),

                  const SizedBox(height: 24),

                  // Security Instruction Banner
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: Colors.amber.shade50,
                      borderRadius: BorderRadius.circular(AppRadius.md),
                      border: Border.all(color: Colors.amber.shade300),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(Icons.shield_outlined, color: Colors.amber.shade900, size: 22),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'सुरक्षा निर्देश:',
                                style: TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.bold,
                                  color: Colors.amber.shade900,
                                ),
                              ),
                              const SizedBox(height: 4),
                              const Text(
                                'यह OTP केवल आपके assigned care staff को बताएं। किसी अन्य व्यक्ति या अज्ञात कॉल पर OTP साझा न करें।',
                                style: TextStyle(
                                  fontSize: 12,
                                  color: Color(0xFF5D4037),
                                  height: 1.4,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),

                  const SizedBox(height: 20),

                  if (otpData.expiresAt.isNotEmpty) ...[
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        const Icon(Icons.timer_outlined, size: 16, color: AppColors.onSurfaceVariant),
                        const SizedBox(width: 6),
                        Text(
                          'Expires at: ${otpData.expiresAt.replaceFirst('T', ' ').split('.').first}',
                          style: const TextStyle(fontSize: 12, color: AppColors.onSurfaceVariant),
                        ),
                      ],
                    ),
                  ],

                  const SizedBox(height: 32),

                  SizedBox(
                    width: double.infinity,
                    height: 48,
                    child: OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                      onPressed: _loadShiftOtp,
                      icon: const Icon(Icons.refresh, size: 18),
                      label: const Text('Refresh OTP Status'),
                    ),
                  ),
                ],
              ),
            );
          },
        ),
      ),
    );
  }
}
