import React, { useState } from 'react';
import {
  BookOpen,
  FilePlus,
  Workflow,
  FolderOpen,
  Bot,
  BellRing,
  ShieldCheck,
  AlertTriangle,
  type LucideIcon
} from 'lucide-react';

interface SubSection {
  title: string;
  steps: string[];
  notes?: string[];
}

interface Category {
  id: string;
  icon: LucideIcon;
  title: string;
  subtitle: string;
  sections: SubSection[];
}

const CATEGORIES: Category[] = [
  {
    id: 'them-tra-cuu',
    icon: FilePlus,
    title: 'Thêm & tra cứu văn bản',
    subtitle: 'Nhập liệu hàng ngày',
    sections: [
      {
        title: 'Thêm văn bản mới',
        steps: [
          'Chọn "Thêm văn bản đi", "Thêm văn bản đến" hoặc "Thêm tài liệu khác" trên thanh menu bên trái.',
          'Chọn loại văn bản. Mỗi loại có nhãn "Chung công ty" (dùng chung toàn công ty, ai cũng lấy số được) hoặc "Phòng ban" (chỉ phòng ban quản lý loại đó mới tạo được).',
          'Mã số hệ thống được tự động cấp theo cú pháp đã cấu hình cho loại văn bản đó (ví dụ CVD/001/2026). Riêng văn bản đến, bạn có thể tự nhập mã số của nơi gửi thay vì để hệ thống cấp.',
          'Điền tiêu đề, ngày ban hành/ngày nhận, nơi gửi (nếu là văn bản đến).',
          'Chọn vị trí lưu trữ vật lý (Kho > Tủ > Ngăn/Hộc) — vị trí này tự điền sẵn nếu bạn chọn một hồ sơ công việc có sẵn vị trí.',
          'Gắn văn bản vào một hoặc nhiều hồ sơ công việc nếu cần (một văn bản có thể thuộc nhiều hồ sơ cùng lúc).',
          'Đính kèm file scan bản cứng đã đóng dấu nếu có — văn bản sẽ tự chuyển trạng thái "Đã xử lý" ngay khi có file.',
          'Điền các trường theo chuẩn ISO 15489 & 9001: độ mật, thời hạn bảo quản, phiên bản, trạng thái hiệu lực — giúp văn bản được phân loại và tra cứu đúng chuẩn.'
        ],
        notes: [
          'Không thể gắn văn bản vào một hồ sơ công việc đã "Đóng hồ sơ" (có biểu tượng khóa) — phải mở lại hồ sơ đó trước.'
        ]
      },
      {
        title: 'Tra cứu văn bản',
        steps: [
          'Dùng ô tìm kiếm ở đầu trang để tìm theo mã số, tiêu đề hoặc nội dung trích xuất bằng OCR/AI.',
          'Vào "Tất cả văn bản", "Văn bản đi", "Văn bản đến" hoặc "Tài liệu khác" để lọc theo nhóm, hoặc dùng bộ lọc nâng cao để lọc theo loại văn bản cụ thể.'
        ],
        notes: [
          'Bạn chỉ nhìn thấy văn bản của phòng ban mình và các văn bản chung công ty do chính bạn lấy số — đây là quy tắc bảo mật của hệ thống, không phải lỗi hiển thị.'
        ]
      }
    ]
  },
  {
    id: 'vong-doi',
    icon: Workflow,
    title: 'Vòng đời văn bản',
    subtitle: 'Chỉnh sửa, xử lý, chuyển giao, hủy',
    sections: [
      {
        title: 'Chỉnh sửa & khóa văn bản',
        steps: [
          'Với văn bản thuộc kho dùng chung công ty do bạn tạo, bạn được chỉnh sửa tự do trong một khoảng thời gian nhất định sau khi tạo (mặc định 4 giờ, do quản trị viên cấu hình) hoặc cho đến khi văn bản có bản scan đính kèm — tùy điều kiện nào tới trước.',
          'Sau khi hết thời gian đó, văn bản hiển thị biểu tượng khóa. Bấm "Yêu cầu chỉnh sửa", nhập lý do và gửi — quản trị viên sẽ xem xét và phê duyệt trong mục "Yêu cầu phê duyệt" ở Cấu hình.'
        ],
        notes: [
          'Văn bản thuộc phòng ban (không phải chung công ty) không bị giới hạn thời gian — nhân viên trong phòng ban đó sửa được bất cứ lúc nào.'
        ]
      },
      {
        title: 'Xử lý văn bản đến & giao việc',
        steps: [
          'Quản trị viên có thể "Gán người xử lý" cho văn bản đến, kèm hạn xử lý và ý kiến chỉ đạo — người được gán sẽ thấy việc này ở mục Thông báo.',
          'Trạng thái "Chưa xử lý / Đã xử lý" tự chuyển theo việc có đính kèm bản scan hay không.',
          'Trạng thái "Giải quyết nội dung" (đã giải quyết / quá hạn) tách biệt hoàn toàn — phản ánh việc công việc trong văn bản thực sự đã được xử lý xong hay chưa, không phụ thuộc vào việc có file scan.'
        ]
      },
      {
        title: 'Chuyển giao & ký nhận bản cứng',
        steps: [
          'Sau khi văn bản đã xử lý (có bản scan), bấm nút chuyển giao (biểu tượng gửi) trên danh sách văn bản để mở "Sổ chuyển giao / ký nhận".',
          'Nhập nơi nhận và ghi chú (tùy chọn) để ghi nhận việc trả bản cứng.',
          'Người nhận xác nhận đã ký nhận trong hệ thống, hoặc bạn tự đánh dấu đã nhận khi có xác nhận bằng giấy.'
        ],
        notes: [
          'Chuyển giao chưa được ký nhận hiện chấm cam trên nút chuyển giao, và xuất hiện trong mục Thông báo của người nhận cho tới khi được xác nhận.'
        ]
      },
      {
        title: 'Hết hạn lưu trữ & hủy bản cứng',
        steps: [
          'Mỗi văn bản có "Thời hạn bảo quản" theo ISO 15489 (5/10/20 năm hoặc vĩnh viễn), tính từ ngày ban hành.',
          'Khi văn bản sắp hoặc đã hết thời hạn bảo quản, hệ thống tự hiển thị cảnh báo trên Bảng điều khiển và trên danh sách văn bản.',
          'Khi bản cứng (giấy) đã thực sự bị hủy sau khi hết hạn, tick chọn các văn bản đủ điều kiện trong danh sách rồi bấm "Lập biên bản hủy".',
          'Nhập số biên bản, lý do hủy và danh sách thành viên hội đồng hủy tài liệu, rồi xác nhận.'
        ],
        notes: [
          'Hệ thống chỉ đánh dấu các văn bản là "Đã hủy bản cứng" — dữ liệu điện tử (nội dung, file scan, lịch sử) vẫn được giữ lại để tra cứu, chỉ riêng bản giấy được coi là đã loại bỏ.',
          'Mọi biên bản hủy đã lập được lưu lại và xem lại được trong mục Báo cáo.'
        ]
      }
    ]
  },
  {
    id: 'ho-so-luu-tru',
    icon: FolderOpen,
    title: 'Hồ sơ công việc & lưu trữ',
    subtitle: 'Dossier, kệ hồ sơ, mã QR',
    sections: [
      {
        title: 'Hồ sơ công việc & Kệ hồ sơ',
        steps: [
          'Vào "Kệ hồ sơ" để xem văn bản được nhóm theo hồ sơ công việc hoặc theo loại văn bản, giống cách sắp xếp hồ sơ vật lý trên kệ thật.',
          'Hồ sơ công việc được tạo và quản lý trong Cấu hình → Loại văn bản & Vị trí — mỗi hồ sơ gắn với một phòng ban (hoặc dùng chung công ty) và một vị trí lưu trữ vật lý cụ thể.',
          'Mỗi hồ sơ công việc được cấp một "Mã hồ sơ" tự động (ví dụ HS/006/2026) ngay khi tạo — số thứ tự tính riêng cho từng phòng ban (và riêng cho hồ sơ chung công ty), giống cách cấp số văn bản. Cú pháp mã này có thể đổi trong Cấu hình.',
          'In "Bìa hồ sơ" (trang bìa chuẩn lưu trữ, liệt kê mục lục văn bản trong hồ sơ cùng mã hồ sơ) ngay từ Kệ hồ sơ hoặc từ Quản lý Mã QR.',
          'Khi công việc đã hoàn tất, bấm "Đóng hồ sơ" trên hồ sơ đó trong Cấu hình.'
        ],
        notes: [
          'Theo ISO 15489, hồ sơ đã đóng sẽ bị khóa: không thể gắn thêm hoặc gỡ văn bản ra khỏi hồ sơ, và không thể sửa/xóa thông tin hồ sơ — phải "Mở lại hồ sơ" trước khi muốn thay đổi.',
          'Một hồ sơ công việc có thể gồm nhiều loại văn bản khác nhau (công văn, quyết định, biên bản...) cùng phục vụ một vụ việc — khác với "loại văn bản", vốn chỉ quyết định cách đánh số và chỉ gắn với đúng 1 văn bản.'
        ]
      },
      {
        title: 'Mã QR & vị trí lưu trữ vật lý',
        steps: [
          'Vào "Quản lý Mã QR" để in mã QR cho từng vị trí lưu trữ (Kho, Tủ, Ngăn/Hộc) hoặc từng hồ sơ công việc.',
          'Dán mã QR đã in lên kệ/tủ/hồ sơ tương ứng ngoài thực tế.',
          'Quét lại mã QR đó bất cứ lúc nào để xem ngay danh sách các vị trí con, hồ sơ và văn bản đang lưu tại đó.'
        ],
        notes: [
          'Quét mã QR xem được ngay cả khi chưa đăng nhập, miễn văn bản đó ở độ mật "Thường".'
        ]
      }
    ]
  },
  {
    id: 'tu-dong-hoa',
    icon: Bot,
    title: 'Tự động hóa & thao tác hàng loạt',
    subtitle: 'AI, quét tự động, sao lưu, bulk action',
    sections: [
      {
        title: 'Số hóa dữ liệu bằng AI',
        steps: [
          'Vào Cấu hình → Cài đặt hệ thống (Admin), bật "Số hóa dữ liệu bằng AI".',
          'Khai báo thư mục quét — nơi bạn sẽ copy các file hồ sơ giấy/scan rời (chưa có trong hệ thống) vào.',
          'Nhập API key Gemini (lấy miễn phí tại aistudio.google.com/apikey) và chọn model.',
          'Lưu cấu hình, sau đó copy file vào đúng thư mục đã khai báo.'
        ],
        notes: [
          'Mỗi ~60 giây hệ thống tự quét thư mục, dùng AI đọc nội dung, tự nhận diện loại văn bản (tạo loại mới nếu công ty chưa có), cấp số hiệu, đổi tên file và tạo văn bản tương ứng — không cần văn bản đã tồn tại từ trước.',
          'Văn bản do AI tạo sẽ hiện nhãn "AI — chờ xác minh"; nên mở từng văn bản kiểm tra lại rồi xác nhận.',
          'Tính năng này chỉ tự nhận diện loại văn bản, chưa tự gắn vào hồ sơ công việc cụ thể — xem "Thao tác hàng loạt" bên dưới để gắn nhanh sau khi số hóa.'
        ]
      },
      {
        title: 'Tự động quét & đính kèm bản scan',
        steps: [
          'Khai báo "Thư mục quét" (Scan Folder) trong Cấu hình — nơi máy scan vật lý lưu file ra.',
          'Bật "Tự động quét & đính kèm bản scan".'
        ],
        notes: [
          'Khác với số hóa AI ở trên: tính năng này chỉ khớp file với văn bản đã có sẵn trong hệ thống (theo tên file, hoặc OCR nếu tên không khớp) rồi tự đính kèm — không tạo văn bản mới.'
        ]
      },
      {
        title: 'Sao lưu dữ liệu',
        steps: [
          'Khai báo một thư mục đồng bộ OneDrive/Google Drive trong Cấu hình.',
          'Bật "Tự động sao lưu định kỳ" — hệ thống tự sao chép dữ liệu và file scan sang thư mục đó mỗi 6 giờ.'
        ]
      },
      {
        title: 'Thao tác hàng loạt',
        steps: [
          'Trong danh sách văn bản, tick chọn nhiều văn bản để hiện thanh thao tác hàng loạt ở đáy màn hình.',
          'Có thể: xuất Excel các văn bản đã chọn; (Admin) đổi phòng ban hoặc gán người xử lý cho cả lô; gắn cả lô vào một hồ sơ công việc (không mất hồ sơ đã gắn trước đó); hoặc lập biên bản hủy hàng loạt nếu tất cả văn bản đã chọn đều đủ điều kiện.'
        ]
      }
    ]
  },
  {
    id: 'theo-doi',
    icon: BellRing,
    title: 'Thông báo & báo cáo',
    subtitle: 'Theo dõi công việc, xuất số liệu',
    sections: [
      {
        title: 'Thông báo',
        steps: [
          'Bấm vào biểu tượng chuông ở đầu trang để xem các việc cần chú ý.',
          'Bấm vào một thông báo để mở ngay văn bản liên quan.'
        ],
        notes: [
          'Chuông tổng hợp 3 loại việc: văn bản đến được gán cho bạn xử lý (kèm cảnh báo quá hạn), chuyển giao đang chờ bạn ký nhận, và (chỉ Admin thấy) văn bản do AI số hóa đang chờ xác minh.'
        ]
      },
      {
        title: 'Báo cáo thống kê',
        steps: [
          'Vào "Báo cáo", chọn khoảng thời gian (và phòng ban, nếu là Admin).',
          'Xem số liệu: tổng số văn bản, theo loại, theo phòng ban, đã/chưa xử lý, quá hạn, thiếu file scan.',
          'Bấm "Xuất Excel" để phục vụ báo cáo công tác văn thư lưu trữ định kỳ.',
          'Xem lại các biên bản hủy tài liệu đã lập, kèm danh sách hội đồng và văn bản đã hủy trong từng biên bản.'
        ]
      }
    ]
  },
  {
    id: 'quan-tri',
    icon: ShieldCheck,
    title: 'Phân quyền & cấu hình',
    subtitle: 'Vai trò, phòng ban, admin',
    sections: [
      {
        title: 'Phân quyền theo phòng ban',
        steps: [
          'Admin: toàn quyền trên mọi phòng ban — quản lý nhân sự, tài khoản, cấu hình hệ thống và các văn bản dùng chung công ty.',
          'Nhân viên: gần như đầy đủ quyền của Admin nhưng chỉ trong phạm vi phòng ban mình — được xem, thêm, sửa, xóa văn bản; tự cấu hình loại văn bản, vị trí lưu trữ vật lý và hồ sơ công việc của phòng ban (kể cả đóng/mở hồ sơ).',
          'Với văn bản chung công ty (không thuộc phòng ban nào), nhân viên chỉ thao tác được trên văn bản do chính mình lấy số, trong khung giờ chỉnh sửa cho phép.'
        ]
      },
      {
        title: 'Cấu hình hệ thống',
        steps: [
          'Nhân viên tự cấu hình quy tắc mã số, vị trí lưu trữ vật lý và hồ sơ công việc cho phòng ban mình trong mục "Cấu hình".',
          'Admin quản lý thêm: danh sách phòng ban, tài khoản người dùng, phê duyệt yêu cầu chỉnh sửa, thương hiệu (logo, tên ứng dụng), các loại văn bản dùng chung công ty, cấu hình số hóa AI, quét tự động và sao lưu dữ liệu.'
        ]
      }
    ]
  }
];

export default function UserGuide() {
  const [activeId, setActiveId] = useState(CATEGORIES[0].id);
  const active = CATEGORIES.find((c) => c.id === activeId) || CATEGORIES[0];

  return (
    <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden flex flex-col h-full">
      <div className="p-6 border-b border-slate-100 flex items-center gap-3 shrink-0">
        <div className="w-10 h-10 bg-blue-50 rounded-xl flex items-center justify-center">
          <BookOpen className="w-5 h-5 text-blue-600" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-slate-900">Hướng dẫn sử dụng</h2>
          <p className="text-xs text-slate-400 font-medium tracking-wide">Các thao tác trên hệ thống quản lý văn thư, chia theo nhóm việc</p>
        </div>
      </div>

      <div className="flex flex-1 min-h-0 overflow-hidden">
        <nav className="w-56 shrink-0 border-r border-slate-100 p-3 space-y-1 overflow-y-auto">
          {CATEGORIES.map((cat) => {
            const isActive = cat.id === activeId;
            return (
              <button
                key={cat.id}
                onClick={() => setActiveId(cat.id)}
                className={`w-full text-left px-3 py-2.5 rounded-xl transition-all flex items-start gap-2.5 ${
                  isActive ? 'bg-blue-50 text-blue-700' : 'text-slate-500 hover:bg-slate-50'
                }`}
              >
                <cat.icon className={`w-4 h-4 mt-0.5 shrink-0 ${isActive ? 'text-blue-600' : 'text-slate-400'}`} />
                <span>
                  <span className="block text-xs font-bold leading-tight">{cat.title}</span>
                  <span className="block text-[10px] text-slate-400 mt-0.5 leading-tight">{cat.subtitle}</span>
                </span>
              </button>
            );
          })}
        </nav>

        <div className="flex-1 p-8 space-y-9 overflow-y-auto">
          {active.sections.map((section) => (
            <div key={section.title} className="space-y-3">
              <h3 className="text-sm font-bold text-slate-900">{section.title}</h3>
              <ol className="space-y-2">
                {section.steps.map((step, i) => (
                  <li key={i} className="flex items-start gap-3 text-sm text-slate-600 leading-relaxed">
                    <span className="w-5 h-5 rounded-full bg-blue-50 text-blue-600 text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      {i + 1}
                    </span>
                    {step}
                  </li>
                ))}
              </ol>
              {section.notes && section.notes.length > 0 && (
                <div className="bg-amber-50 border border-amber-100 rounded-2xl p-4 space-y-2 mt-3">
                  {section.notes.map((note, i) => (
                    <p key={i} className="flex items-start gap-2 text-xs text-amber-800 leading-relaxed">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      {note}
                    </p>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
