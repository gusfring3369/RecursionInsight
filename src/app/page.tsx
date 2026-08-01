import { Editor } from "@/components/Editor";
import { CallTree } from "@/components/CallTree";
import { CallStack } from "@/components/CallStack";
import { Timeline } from "@/components/Timeline";
import { TopBar } from "@/components/TopBar";
import { OutputConsole } from "@/components/OutputConsole";

export default function Home() {
  return (
    <main className="h-dvh min-h-[560px] bg-black text-white flex flex-col p-4 md:p-6 lg:p-8 relative overflow-hidden">
      {/* Premium Background Effects */}
      <div className="absolute top-0 left-0 w-full h-full overflow-hidden pointer-events-none z-0">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-blue-900/20 blur-[120px]"></div>
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-purple-900/20 blur-[120px]"></div>
      </div>

      <div className="relative z-10 flex-1 min-h-0 flex flex-col max-w-[1600px] w-full mx-auto shadow-2xl rounded-xl border border-gray-800/60 bg-gray-950/80 backdrop-blur-sm overflow-hidden">
        {/* Header */}
        <TopBar />

        {/* Main Content Area */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Left: Code Editor + Output */}
          <div className="flex flex-col min-h-0 lg:w-[30%] border-b lg:border-b-0 lg:border-r border-gray-800">
            <div className="flex-[3] min-h-0 overflow-hidden">
              <Editor />
            </div>
            <div className="flex-1 min-h-[40px] border-t border-gray-800">
              <OutputConsole />
            </div>
          </div>

          {/* Center: Call Tree */}
          <div className="flex-1 min-h-0 lg:w-[40%] border-b lg:border-b-0 border-gray-800 relative z-0">
            <CallTree />
          </div>

          {/* Right: Call Stack */}
          <div className="min-h-0 lg:w-[30%] border-t lg:border-t-0 lg:border-l border-gray-800">
            <CallStack />
          </div>
        </div>

        {/* Bottom: Timeline */}
        <div className="h-24 shrink-0">
          <Timeline />
        </div>
      </div>
    </main>
  );
}
